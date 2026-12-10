<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\ExecutionStepResult;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * "Why did this run fail where that one succeeded" is the question the product
 * exists to answer, so the comparison has to name the first step where the two
 * runs stopped agreeing — not just dump two lists side by side.
 */
class ExecutionCompareTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workflow $workflow;

    private Step $first;

    private Step $second;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);

        $this->workflow = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'status' => 'active',
        ]);

        $this->first = Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'http_request',
            'label' => 'Fetch quote',
        ]);

        $this->second = Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'slack_message',
            'label' => 'Notify',
        ]);
    }

    /**
     * @param  array<int, array<string, mixed>>  $steps  step_id => result fields
     */
    private function execution(string $status, array $steps, ?Workflow $workflow = null): Execution
    {
        $execution = Execution::factory()->create([
            'workflow_id' => ($workflow ?? $this->workflow)->id,
            'triggered_by' => 'manual',
            'status' => $status,
            'started_at' => now()->subMinute(),
        ]);

        foreach ($steps as $stepId => $fields) {
            ExecutionStepResult::create(array_merge([
                'execution_id' => $execution->id,
                'step_id' => $stepId,
                'status' => 'completed',
                'input_data' => ['quote' => 'EURUSD'],
                'output_data' => ['ok' => true],
                'started_at' => now()->subMinute(),
                'completed_at' => now()->subSeconds(30),
                'attempt_number' => 1,
            ], $fields));
        }

        return $execution;
    }

    public function test_it_names_the_first_step_where_two_runs_diverged(): void
    {
        $broken = $this->execution('failed', [
            $this->first->id => ['status' => 'completed'],
            $this->second->id => [
                'status' => 'failed',
                'attempt_number' => 3,
                'error_message' => 'Slack returned HTTP 404: no_team',
            ],
        ]);

        $good = $this->execution('completed', [
            $this->first->id => ['status' => 'completed'],
            $this->second->id => ['status' => 'completed'],
        ]);

        $data = $this->getJson("/api/executions/{$broken->id}/compare?with={$good->id}")
            ->assertOk()
            ->json('data');

        $this->assertSame($broken->id, $data['left']['id']);
        $this->assertSame($good->id, $data['right']['id']);

        // The client links from here to the definition diff, which lives under
        // the workflow: the comparison has to name it.
        $this->assertSame($this->workflow->id, $data['left']['workflow_id']);
        $this->assertSame($this->workflow->id, $data['right']['workflow_id']);
        $this->assertArrayHasKey('workflow_version_id', $data['left']);

        $this->assertNotNull($data['first_divergence']);
        $this->assertSame($this->second->id, $data['first_divergence']['step_id']);
        $this->assertSame('Notify', $data['first_divergence']['label']);
        $this->assertSame('failed', $data['first_divergence']['left_status']);
        $this->assertSame('completed', $data['first_divergence']['right_status']);

        $notify = collect($data['steps'])->firstWhere('step_id', $this->second->id);
        $this->assertSame(3, $notify['left']['attempts']);
        $this->assertSame(1, $notify['right']['attempts']);

        // Both runs carry the same payload here, so nothing is sent: "same" is
        // already said by same_input / same_output.
        $fetch = collect($data['steps'])->firstWhere('step_id', $this->first->id);
        $this->assertNull($fetch['input']);
        $this->assertNull($fetch['output']);
    }

    public function test_it_shows_both_payloads_when_they_changed(): void
    {
        $a = $this->execution('completed', [
            $this->first->id => [
                'input_data' => ['quote' => 'EURUSD'],
                'output_data' => ['price' => 1.08],
            ],
        ]);

        $b = $this->execution('completed', [
            $this->first->id => [
                'input_data' => ['quote' => 'GBPUSD'],
                'output_data' => ['price' => 1.27],
            ],
        ]);

        $data = $this->getJson("/api/executions/{$a->id}/compare?with={$b->id}")
            ->assertOk()
            ->json('data');

        $row = $data['steps'][0];

        $this->assertFalse($row['same_input']);
        $this->assertSame('{"quote":"EURUSD"}', $row['input']['left']['json']);
        $this->assertSame('{"quote":"GBPUSD"}', $row['input']['right']['json']);
        $this->assertFalse($row['input']['left']['truncated']);

        $this->assertSame('{"price":1.08}', $row['output']['left']['json']);
        $this->assertSame('{"price":1.27}', $row['output']['right']['json']);
    }

    public function test_a_runaway_payload_is_truncated_instead_of_downloaded(): void
    {
        $big = str_repeat('x', 5000);

        $a = $this->execution('completed', [
            $this->first->id => ['output_data' => ['text' => $big]],
        ]);

        $b = $this->execution('completed', [
            $this->first->id => ['output_data' => ['text' => 'short']],
        ]);

        $row = $this->getJson("/api/executions/{$a->id}/compare?with={$b->id}")
            ->assertOk()
            ->json('data.steps.0');

        $this->assertTrue($row['output']['left']['truncated']);
        $this->assertFalse($row['output']['right']['truncated']);
        $this->assertLessThanOrEqual(4005, mb_strlen($row['output']['left']['json']));
    }

    public function test_it_defaults_to_the_last_successful_run(): void
    {
        $broken = $this->execution('failed', [$this->first->id => ['status' => 'failed']]);

        $older = $this->execution('completed', [$this->first->id => ['status' => 'completed']]);
        $older->started_at = now()->subHour();
        $older->save();

        $newer = $this->execution('completed', [$this->first->id => ['status' => 'completed']]);

        $data = $this->getJson("/api/executions/{$broken->id}/compare")->assertOk()->json('data');

        $this->assertSame($newer->id, $data['right']['id'], 'the most recent successful run, not the oldest');
    }

    public function test_it_refuses_two_runs_of_different_workflows(): void
    {
        $mine = $this->execution('failed', [$this->first->id => ['status' => 'failed']]);

        $other = Workflow::factory()->create(['workspace_id' => $this->workspace->id, 'status' => 'active']);
        $foreign = $this->execution('completed', [], $other);

        $this->getJson("/api/executions/{$mine->id}/compare?with={$foreign->id}")
            ->assertStatus(422)
            ->assertJson(['message' => 'Both executions must belong to the same workflow.']);
    }

    public function test_it_is_scoped_to_the_workspace(): void
    {
        $mine = $this->execution('completed', []);

        $otherWorkspace = Workspace::factory()->create();
        $foreignWorkflow = Workflow::factory()->create([
            'workspace_id' => $otherWorkspace->id,
            'status' => 'active',
        ]);
        $foreign = $this->execution('completed', [], $foreignWorkflow);

        $this->getJson("/api/executions/{$mine->id}/compare?with={$foreign->id}")->assertNotFound();
        $this->getJson("/api/executions/{$foreign->id}/compare")->assertNotFound();
    }

    public function test_jsonb_key_order_does_not_mark_the_output_as_changed(): void
    {
        // Postgres reorders jsonb keys on the way out: the same payload comes
        // back with a different key order and must still be "unchanged".
        $left = $this->execution('completed', [
            $this->first->id => ['output_data' => ['alpha' => 1, 'beta' => 2, 'nested' => ['x' => 1, 'y' => 2]]],
        ]);

        $right = $this->execution('completed', [
            $this->first->id => ['output_data' => ['beta' => 2, 'alpha' => 1, 'nested' => ['y' => 2, 'x' => 1]]],
        ]);

        $step = $this->getJson("/api/executions/{$left->id}/compare?with={$right->id}")
            ->assertOk()
            ->json('data.steps.0');

        $this->assertTrue($step['same_output']);
        $this->assertTrue($step['same_input']);
    }
}
