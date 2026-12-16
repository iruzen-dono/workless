<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Models\Workspace;
use App\Services\WorkflowSnapshot;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The version history is the other half of "you can audit it": an execution
 * cites a version, so the UI has to show what that version was — and let you go
 * back without erasing the record.
 */
class WorkflowVersionTest extends TestCase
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

    private function pin(): ?WorkflowVersion
    {
        return app(WorkflowSnapshot::class)->pin($this->workflow->fresh());
    }

    public function test_it_lists_versions_newest_first_and_marks_the_current_one(): void
    {
        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'http_request',
            'config' => ['url' => 'https://example.test/a'],
        ]);
        $v1 = $this->pin();

        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'delay',
            'config' => ['seconds' => 5],
        ]);
        $v2 = $this->pin();

        $rows = $this->getJson("/api/workflows/{$this->workflow->id}/versions")
            ->assertOk()
            ->json('data');

        $this->assertCount(2, $rows);
        $this->assertSame($v2->version_number, $rows[0]['version_number'], 'newest first');
        $this->assertTrue($rows[0]['is_current']);
        $this->assertSame(2, $rows[0]['steps']);
        $this->assertSame($v1->version_number, $rows[1]['version_number']);
        $this->assertFalse($rows[1]['is_current']);
        $this->assertSame(1, $rows[1]['steps']);
    }

    public function test_it_returns_the_definition_of_one_version(): void
    {
        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'http_request',
            'config' => ['url' => 'https://example.test/a'],
        ]);
        $version = $this->pin();

        $data = $this->getJson("/api/workflows/{$this->workflow->id}/versions/{$version->id}")
            ->assertOk()
            ->json('data');

        $this->assertSame($version->version_number, $data['version_number']);
        $this->assertSame('https://example.test/a', $data['definition']['steps'][0]['config']['url']);
    }

    public function test_restoring_rebuilds_the_live_graph_and_pins_a_new_version(): void
    {
        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'http_request',
            'config' => ['url' => 'https://example.test/old'],
            'label' => 'Original',
        ]);
        $v1 = $this->pin();

        // Edit the live step, pin the new graph.
        $this->workflow->steps()->first()->update(['config' => ['url' => 'https://example.test/new']]);
        $v2 = $this->pin();
        $this->assertGreaterThan($v1->version_number, $v2->version_number, 'the edit minted a version');

        $response = $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$v1->id}/restore")
            ->assertOk()
            ->json('data');

        // The live graph is back to v1's config...
        $live = $this->workflow->fresh()->steps()->get();
        $this->assertCount(1, $live);
        $this->assertSame('https://example.test/old', $live[0]->config['url']);
        $this->assertSame('Original', $live[0]->label);

        // ...and that restore is itself a new version, not a rewrite.
        $this->assertSame($v1->version_number, $response['restored_from']);
        $this->assertGreaterThan($v2->version_number, $response['version']);
        $this->assertSame(3, WorkflowVersion::where('workflow_id', $this->workflow->id)->count());
        $this->assertTrue(WorkflowVersion::find($v2->id) !== null, 'history is untouched');
    }

    public function test_restoring_rewires_connections_to_the_rebuilt_steps(): void
    {
        $a = Step::factory()->create(['workflow_id' => $this->workflow->id, 'step_type' => 'http_request', 'config' => []]);
        $b = Step::factory()->create(['workflow_id' => $this->workflow->id, 'step_type' => 'delay', 'config' => ['seconds' => 1]]);
        $this->workflow->stepConnections()->create([
            'source_step_id' => $a->id,
            'target_step_id' => $b->id,
            'type' => 'default',
        ]);
        $version = $this->pin();

        $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$version->id}/restore")->assertOk();

        $connections = $this->workflow->fresh()->stepConnections()->get();
        $steps = $this->workflow->fresh()->steps()->pluck('id')->all();

        $this->assertCount(1, $connections);
        $this->assertContains($connections[0]->source_step_id, $steps, 'rewired to the new rows');
        $this->assertContains($connections[0]->target_step_id, $steps);
        $this->assertNotSame($a->id, $connections[0]->source_step_id, 'old ids are gone');
    }

    public function test_restore_is_refused_while_an_execution_is_running(): void
    {
        Step::factory()->create(['workflow_id' => $this->workflow->id, 'step_type' => 'delay', 'config' => []]);
        $version = $this->pin();

        Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'status' => 'running',
            'started_at' => now(),
        ]);

        $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$version->id}/restore")
            ->assertStatus(409);
    }

    public function test_restore_is_refused_while_an_execution_is_paused_for_an_approval(): void
    {
        $step = Step::factory()->create(['workflow_id' => $this->workflow->id, 'step_type' => 'delay', 'config' => []]);
        $version = $this->pin();

        // An approval pauses the run at the gate, `resume_step_id` pointing at
        // the step it must come back to.
        $paused = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'status' => 'paused',
            'started_at' => now(),
            'resume_step_id' => $step->id,
        ]);

        $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$version->id}/restore")
            ->assertStatus(409);

        // And the cursor is still there: a restore deletes the steps, and the
        // foreign key is nullOnDelete — the resumed run would silently restart
        // from the top on a graph it never started with.
        $this->assertSame($step->id, $paused->refresh()->resume_step_id);
    }

    public function test_versions_are_scoped_to_the_workspace_and_the_workflow(): void
    {
        Step::factory()->create(['workflow_id' => $this->workflow->id, 'step_type' => 'delay', 'config' => []]);
        $version = $this->pin();

        $otherWorkspace = Workspace::factory()->create();
        $foreign = Workflow::factory()->create([
            'workspace_id' => $otherWorkspace->id,
            'status' => 'active',
        ]);

        // Same workspace, different workflow: the version does not belong here.
        $this->getJson("/api/workflows/{$foreign->id}/versions/{$version->id}")->assertNotFound();
        // Different workspace entirely.
        $this->getJson("/api/workflows/{$foreign->id}/versions")->assertNotFound();
    }

    public function test_restoring_an_empty_version_is_refused(): void
    {
        $empty = WorkflowVersion::create([
            'workflow_id' => $this->workflow->id,
            'version_number' => 1,
            'definition' => ['steps' => [], 'connections' => []],
        ]);

        $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$empty->id}/restore")
            ->assertStatus(422);
    }
}
