<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\ExecutionStepResult;
use App\Models\Step;
use App\Models\StepConnection;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The AI runner is unit-tested in tests/Unit/AiRunnerTest.php.
 * These tests prove it is actually wired into the execution engine:
 * DispatcherJob -> StepRunnerService -> AiRunner -> persisted step result.
 */
class AiStepExecutionTest extends TestCase
{
    use RefreshDatabase;

    private function executionFor(Workflow $workflow, array $input = []): Execution
    {
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        return Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => $input,
        ]);
    }

    private function runDispatcher(Execution $execution): void
    {
        (new DispatcherJob($execution))->handle(new StepRunnerService);
    }

    public function test_ai_step_output_is_persisted_on_the_execution(): void
    {
        Http::fake([
            'api.openai.com/v1/chat/completions' => Http::response([
                'model' => 'gpt-4o-mini',
                'choices' => [['message' => ['content' => 'Billing is overdue.']]],
                'usage' => ['prompt_tokens' => 9, 'completion_tokens' => 4, 'total_tokens' => 13],
            ]),
        ]);

        $workflow = Workflow::factory()->create(['status' => 'active']);
        $step = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'ai',
            'label' => 'Summarise the ticket',
            'config' => [
                'provider' => 'openai',
                'model' => 'gpt-4o-mini',
                'prompt' => 'Summarise {{topic}} in one line.',
                'api_key' => 'sk-test',
            ],
        ]);

        $execution = $this->executionFor($workflow, ['topic' => 'billing']);

        $this->runDispatcher($execution);

        $execution->refresh();
        $this->assertSame('completed', $execution->status);
        $this->assertNotNull($execution->completed_at);

        $result = ExecutionStepResult::where('execution_id', $execution->id)
            ->where('step_id', $step->id)
            ->firstOrFail();

        $this->assertSame('completed', $result->status);
        $this->assertSame('Billing is overdue.', $result->output_data['data']['response']);
        $this->assertSame('openai', $result->output_data['data']['provider']);
        $this->assertSame(13, $result->output_data['data']['usage']['total_tokens']);

        // The interpolated prompt is what actually left the process.
        Http::assertSent(function ($request) {
            return $request->data()['messages'][0]['content'] === 'Summarise billing in one line.';
        });
    }

    public function test_provider_error_fails_the_execution_with_the_reason(): void
    {
        Http::fake([
            'api.openai.com/*' => Http::response(['error' => ['message' => 'Incorrect API key provided']], 401),
        ]);

        $workflow = Workflow::factory()->create(['status' => 'active']);
        $step = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'ai',
            'config' => ['provider' => 'openai', 'prompt' => 'Hello', 'api_key' => 'sk-bad'],
        ]);

        $execution = $this->executionFor($workflow);

        $this->runDispatcher($execution);

        $execution->refresh();
        $this->assertSame('failed', $execution->status);
        $this->assertStringContainsString('Incorrect API key provided', (string) $execution->error_message);

        $result = ExecutionStepResult::where('execution_id', $execution->id)
            ->where('step_id', $step->id)
            ->firstOrFail();

        $this->assertSame('failed', $result->status);
        $this->assertSame(401, $result->output_data['status']);

        // execution_logs.level is an enum (info|warn|error|debug): a 'warning'
        // value only breaks on PostgreSQL, so pin the stored value here.
        $this->assertDatabaseHas('execution_logs', [
            'execution_id' => $execution->id,
            'step_id' => $step->id,
            'level' => 'warn',
        ]);
    }

    public function test_webhook_trigger_is_skipped_and_the_ai_step_runs_downstream(): void
    {
        // The ollama default points at loopback: an instance that means to reach
        // its own machine says so, and the guard lets it through.
        config(['workless.http.allow_private' => true]);

        Http::fake([
            'localhost:11434/v1/chat/completions' => Http::response([
                'model' => 'llama3.2',
                'choices' => [['message' => ['content' => 'local answer']]],
            ]),
        ]);

        $workflow = Workflow::factory()->create(['status' => 'active']);

        $trigger = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'webhook',
            'label' => 'Incoming ticket',
            'config' => [],
        ]);

        $ai = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'ai',
            'label' => 'Answer locally',
            'config' => ['provider' => 'ollama', 'prompt' => 'Answer: {{message}}'],
        ]);

        StepConnection::create([
            'workflow_id' => $workflow->id,
            'source_step_id' => $trigger->id,
            'target_step_id' => $ai->id,
            'type' => 'success',
        ]);

        $execution = $this->executionFor($workflow, ['message' => 'Where is my order?']);

        $this->runDispatcher($execution);

        $execution->refresh();
        $this->assertSame('completed', $execution->status);

        $this->assertDatabaseMissing('execution_step_results', [
            'execution_id' => $execution->id,
            'step_id' => $trigger->id,
        ]);

        $result = ExecutionStepResult::where('execution_id', $execution->id)
            ->where('step_id', $ai->id)
            ->firstOrFail();

        $this->assertSame('completed', $result->status);
        $this->assertSame('local answer', $result->output_data['data']['response']);

        Http::assertSent(function ($request) {
            return $request->url() === 'http://localhost:11434/v1/chat/completions'
                && $request->data()['messages'][0]['content'] === 'Answer: Where is my order?'
                && ! $request->hasHeader('Authorization');
        });
    }
}
