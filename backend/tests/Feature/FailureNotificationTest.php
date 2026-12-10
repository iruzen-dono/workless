<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Step;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A failed run has to reach a human without anyone opening the dashboard.
 *
 * The channel is a webhook on the workflow: no account, no key, works with
 * Slack, Discord or anything that takes JSON. These tests pin the three things
 * that make it trustworthy — it carries the audit coordinates, it never
 * changes the run's outcome, and it obeys the same target guard as a step.
 */
class FailureNotificationTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @param  array<string, mixed>  $overrides
     * @return array{0: Execution, 1: Workflow, 2: WorkflowVersion}
     */
    private function failingRun(array $overrides = []): array
    {
        $workflow = Workflow::factory()->create(array_merge([
            'status' => 'active',
            'failure_webhook_url' => 'https://93.184.216.34/run',
            'failure_webhook_format' => 'generic',
        ], $overrides));

        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'ai',
            'label' => 'Call the model',
            'config' => [
                'provider' => 'openai',
                'prompt' => 'Hello',
                'api_key' => 'sk-test',
            ],
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => [],
        ]);

        // The model endpoint is down for the whole test: the run must fail.
        Http::fake([
            'api.openai.com/*' => Http::response(['error' => ['message' => 'upstream down']], 500),
            '93.184.216.34/*' => Http::response('', 200),
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        return [$execution->refresh(), $workflow, $version->refresh()];
    }

    public function test_a_failed_run_posts_its_coordinates_to_the_workflow_webhook(): void
    {
        [$execution, $workflow, $version] = $this->failingRun();

        $this->assertSame('failed', $execution->status);

        $hook = collect(Http::recorded())
            ->map(fn ($pair) => $pair[0])
            ->first(fn ($request) => str_contains($request->url(), '93.184.216.34'));

        $this->assertNotNull($hook, 'the notification was never sent');

        $body = $hook->data();

        $this->assertSame('execution.failed', $body['event']);
        $this->assertSame($execution->id, $body['execution']['id']);
        $this->assertSame($workflow->name, $body['execution']['workflow_name']);
        $this->assertSame($version->version_number, $body['execution']['version_number']);
        $this->assertSame('Call the model', $body['step']['label']);
        $this->assertSame('ai', $body['step']['step_type']);
        $this->assertStringContainsString('upstream down', (string) $body['step']['error_message']);
    }

    public function test_a_slack_format_sends_the_one_line_a_slack_hook_understands(): void
    {
        [, , $version] = $this->failingRun(['failure_webhook_format' => 'slack']);

        $hook = collect(Http::recorded())
            ->map(fn ($pair) => $pair[0])
            ->first(fn ($request) => str_contains($request->url(), '93.184.216.34'));

        $this->assertNotNull($hook, 'the notification was never sent');

        $text = (string) ($hook->data()['text'] ?? '');

        $this->assertStringContainsString('failed at Call the model', $text);
        $this->assertStringContainsString('(v'.$version->version_number.')', $text);
        $this->assertArrayNotHasKey('event', $hook->data());
    }

    public function test_the_guard_refuses_a_private_notification_endpoint_and_says_so_in_the_run_log(): void
    {
        [$execution] = $this->failingRun(['failure_webhook_url' => 'http://127.0.0.1:9999/hook']);

        Http::assertNotSent(fn ($request) => str_contains($request->url(), '127.0.0.1'));

        $log = ExecutionLog::where('execution_id', $execution->id)
            ->where('message', 'like', 'Failure notification not sent:%')
            ->first();

        $this->assertNotNull($log, 'the refusal has to be visible in the run, not swallowed');
        $this->assertSame('warn', $log->level);
        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', $log->message);
    }

    public function test_a_run_without_a_webhook_stays_silent(): void
    {
        [$execution] = $this->failingRun(['failure_webhook_url' => null]);

        $this->assertSame('failed', $execution->status);
        Http::assertNotSent(fn ($request) => ! str_contains($request->url(), 'api.openai.com'));
    }

    public function test_a_broken_webhook_does_not_change_the_run_outcome(): void
    {
        $workflow = Workflow::factory()->create([
            'status' => 'active',
            'failure_webhook_url' => 'https://93.184.216.34/run',
        ]);

        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'ai',
            'label' => 'Call the model',
            'config' => ['provider' => 'openai', 'prompt' => 'Hello', 'api_key' => 'sk-test'],
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => [],
        ]);

        Http::fake([
            'api.openai.com/*' => Http::response(['error' => ['message' => 'down']], 500),
            '93.184.216.34/*' => fn () => throw new ConnectionException('host unreachable'),
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        $execution->refresh();
        $this->assertSame('failed', $execution->status);

        $this->assertTrue(
            ExecutionLog::where('execution_id', $execution->id)
                ->where('message', 'like', 'Failure notification could not be delivered:%')
                ->exists(),
            'a dead endpoint has to be reported in the log, not thrown into the run',
        );
    }
}
