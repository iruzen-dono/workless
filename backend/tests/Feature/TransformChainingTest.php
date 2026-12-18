<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\Step;
use App\Models\StepConnection;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A step's output is what the next step reads. `transform` returns its value
 * under `result` — and its own help in the builder says so: "L'étape suivante
 * lit le résultat sous `result`". The dispatcher merges only `data` at the
 * root of the next input, so `{{result}}` in the next step stayed literal.
 */
class TransformChainingTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_transform_result_reaches_the_next_step_as_result(): void
    {
        $workflow = Workflow::factory()->create(['status' => 'active']);
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        $upper = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'transform',
            'label' => 'upper',
            'config' => ['operation' => 'upper', 'source_field' => 'name'],
        ]);

        $format = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'transform',
            'label' => 'format',
            'config' => ['operation' => 'format', 'template' => 'Hello {{result}} from {{country}}'],
        ]);

        StepConnection::create([
            'workflow_id' => $workflow->id,
            'source_step_id' => $upper->id,
            'target_step_id' => $format->id,
            'type' => 'success',
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => ['name' => 'ada', 'country' => 'Togo'],
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        $this->assertSame('completed', $execution->fresh()->status);

        $output = $execution->executionStepResults()->where('step_id', $format->id)->first()->output_data;

        $this->assertSame('Hello ADA from Togo', $output['result']);
    }
}
