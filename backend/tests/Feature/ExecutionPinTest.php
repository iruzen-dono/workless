<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Pinning is what keeps the product's own promise from being deleted by a cron
 * job: a run can be proven later, unless retention quietly removed it first.
 */
class ExecutionPinTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workflow $workflow;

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
    }

    private function execution(string $status = 'completed'): Execution
    {
        $version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);

        return Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $version->id,
            'status' => $status,
            'created_at' => now()->subDays(60),
            'updated_at' => now()->subDays(60),
        ]);
    }

    public function test_a_finished_execution_can_be_pinned_with_a_reason(): void
    {
        $execution = $this->execution();

        $this->postJson("/api/executions/{$execution->id}/pin", ['note' => 'the invoice run of the 3rd'])
            ->assertOk()
            ->assertJsonPath('message', 'Execution pinned: retention will not purge it.')
            ->assertJsonPath('data.pin_note', 'the invoice run of the 3rd');

        $execution->refresh();

        $this->assertNotNull($execution->pinned_at);
        $this->assertSame('the invoice run of the 3rd', $execution->pin_note);
    }

    public function test_a_run_still_writing_its_history_cannot_be_pinned(): void
    {
        $execution = $this->execution('running');

        $this->postJson("/api/executions/{$execution->id}/pin")
            ->assertStatus(422)
            ->assertJsonPath('message', 'Only a finished execution can be pinned: there is nothing to keep yet.');

        $this->assertNull($execution->fresh()->pinned_at);
    }

    public function test_pinning_twice_is_not_an_error_and_keeps_the_first_date(): void
    {
        $execution = $this->execution();

        $this->postJson("/api/executions/{$execution->id}/pin")->assertOk();
        $first = $execution->fresh()->pinned_at;

        $this->travel(2)->hours();

        $this->postJson("/api/executions/{$execution->id}/pin")
            ->assertOk()
            ->assertJsonPath('message', 'This execution is already pinned.');

        $this->assertEquals($first, $execution->fresh()->pinned_at);
    }

    public function test_unpinning_puts_the_run_back_under_retention(): void
    {
        $execution = $this->execution();
        $execution->update(['pinned_at' => now(), 'pin_note' => 'kept for the audit']);

        $this->deleteJson("/api/executions/{$execution->id}/pin")
            ->assertOk()
            ->assertJsonPath('message', 'Execution unpinned: retention applies to it again.');

        $execution->refresh();

        $this->assertNull($execution->pinned_at);
        $this->assertNull($execution->pin_note);
    }

    public function test_another_workspace_cannot_pin_your_run(): void
    {
        $execution = $this->execution();

        $otherWorkspace = Workspace::factory()->create();
        $otherTeam = Team::factory()->create(['workspace_id' => $otherWorkspace->id]);
        $outsider = User::factory()->create();
        TeamMember::factory()->create(['team_id' => $otherTeam->id, 'user_id' => $outsider->id, 'role' => 'admin']);

        Sanctum::actingAs($outsider);

        $this->postJson("/api/executions/{$execution->id}/pin")->assertNotFound();
        $this->deleteJson("/api/executions/{$execution->id}/pin")->assertNotFound();

        $this->assertNull($execution->fresh()->pinned_at);
    }
}
