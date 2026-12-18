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
use Tests\TestCase;

/**
 * A condition's two outputs are its yes and no handles. The canvas saved both
 * as `success`, and the dispatcher queued every `success` edge without reading
 * the boolean — so a graph "condition → oui : publier / non : alerter" ran both
 * branches whatever the test said.
 *
 * The false branch is now stored as an `error` connection and the dispatcher
 * follows it on `result === false`, without marking the run as failed.
 */
class ConditionRoutingTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @return array{0: Execution, 1: Step, 2: Step}
     */
    private function makeExecution(mixed $flag, ?string $operator = null, mixed $value = true): array
    {
        $workflow = Workflow::factory()->create(['status' => 'active']);
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        $condition = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'condition',
            'label' => 'Is it on?',
            'config' => [
                'field' => 'flag',
                'operator' => $operator ?? '==',
                'value' => $value,
            ],
        ]);

        $yes = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'transform',
            'label' => 'Publish',
            'config' => ['operation' => 'upper', 'source_field' => 'name'],
        ]);

        $no = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'transform',
            'label' => 'Alert',
            'config' => ['operation' => 'lower', 'source_field' => 'name'],
        ]);

        StepConnection::create([
            'workflow_id' => $workflow->id,
            'source_step_id' => $condition->id,
            'target_step_id' => $yes->id,
            'type' => 'success',
        ]);

        // The false branch: an `error` connection, which is what the builder
        // now writes for the node's `no` (today `error`) handle.
        StepConnection::create([
            'workflow_id' => $workflow->id,
            'source_step_id' => $condition->id,
            'target_step_id' => $no->id,
            'type' => 'error',
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => ['flag' => $flag, 'name' => 'Ada'],
        ]);

        return [$execution, $yes, $no];
    }

    private function ran(Execution $execution, Step $step): bool
    {
        return ExecutionStepResult::where('execution_id', $execution->id)
            ->where('step_id', $step->id)
            ->exists();
    }

    public function test_a_true_condition_takes_the_yes_branch_only(): void
    {
        [$execution, $yes, $no] = $this->makeExecution(true);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        $this->assertTrue($this->ran($execution, $yes), 'The yes branch must run.');
        $this->assertFalse($this->ran($execution, $no), 'The no branch must not run.');
        $this->assertSame('completed', $execution->fresh()->status);
    }

    public function test_a_false_condition_takes_the_no_branch_only(): void
    {
        [$execution, $yes, $no] = $this->makeExecution(false);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        $this->assertFalse($this->ran($execution, $yes), 'The yes branch must not run.');
        $this->assertTrue($this->ran($execution, $no), 'The no branch must run.');

        // Following the false branch is a routing decision, not a failure: the
        // run is not `completed_with_errors`.
        $this->assertSame('completed', $execution->fresh()->status);
    }

    public function test_a_false_condition_without_a_false_branch_ends_the_run_cleanly(): void
    {
        [$execution, $yes, $no] = $this->makeExecution(false);

        // The graph has no false branch at all: the node and its edge are gone.
        // (Deleting the edge alone would leave the target orphaned, and an
        // orphan with nothing pointing at it is a starting step.)
        StepConnection::where('target_step_id', $no->id)->delete();
        $no->delete();

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        $this->assertFalse($this->ran($execution, $yes));
        $this->assertSame('completed', $execution->fresh()->status);
    }

    public function test_a_connection_expression_reads_the_operator_the_condition_step_reads(): void
    {
        // `condition_expression` gates an edge on the previous step's result.
        // `>=` used to fall through to `==` in silence (600 >= 500 was false),
        // so the gated step never ran and nothing said why.
        $workflow = Workflow::factory()->create(['status' => 'active']);
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        $condition = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'condition',
            'label' => 'Is it there?',
            'config' => ['field' => 'n', 'operator' => '==', 'value' => 600],
        ]);

        $gated = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'transform',
            'label' => 'Gated',
            'config' => ['operation' => 'upper', 'source_field' => 'name'],
        ]);

        StepConnection::create([
            'workflow_id' => $workflow->id,
            'source_step_id' => $condition->id,
            'target_step_id' => $gated->id,
            'type' => 'success',
            'condition_expression' => ['field' => 'actual', 'operator' => '>=', 'value' => 500],
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => ['n' => 600, 'name' => 'Ada'],
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        $this->assertTrue($this->ran($execution, $gated), '600 >= 500 must let the gated step run.');
        $this->assertSame('completed', $execution->fresh()->status);
    }
}
