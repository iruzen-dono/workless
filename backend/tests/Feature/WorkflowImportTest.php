<?php

namespace Tests\Feature;

use App\Models\StepConnection;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Importing a graph is a second door into the same rules.
 *
 * The builder refuses a connection that would close a loop, and the import used
 * to insert whatever it was given: a JSON file was a documented way around the
 * rule, producing a graph the dispatcher re-queues until the run budget kills
 * it. Import is all-or-nothing, so the refusal has to leave nothing behind.
 */
class WorkflowImportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);

        Sanctum::actingAs($user);
    }

    public function test_an_import_with_a_cycle_creates_nothing(): void
    {
        $before = Workflow::count();

        $this->postJson('/api/workflows/import', [
            'name' => 'Looping import',
            'steps' => [
                ['step_type' => 'transform', 'config' => ['operation' => 'trim', 'source_field' => 'a']],
                ['step_type' => 'transform', 'config' => ['operation' => 'trim', 'source_field' => 'b']],
            ],
            'connections' => [
                ['source_step_index' => 0, 'target_step_index' => 1],
                ['source_step_index' => 1, 'target_step_index' => 0],
            ],
        ])
            ->assertStatus(422)
            ->assertJsonPath('message', 'This import contains a cycle: the engine would re-queue the same steps for ever.');

        $this->assertSame($before, Workflow::count(), 'the refusal must not leave a half-imported graph');
        $this->assertSame(0, StepConnection::count());
    }

    public function test_a_self_loop_is_also_a_cycle(): void
    {
        $this->postJson('/api/workflows/import', [
            'name' => 'Self loop',
            'steps' => [['step_type' => 'transform', 'config' => ['operation' => 'trim', 'source_field' => 'a']]],
            'connections' => [['source_step_index' => 0, 'target_step_index' => 0]],
        ])->assertStatus(422);
    }

    public function test_an_acyclic_import_still_works(): void
    {
        $response = $this->postJson('/api/workflows/import', [
            'name' => 'Linear import',
            'steps' => [
                ['step_type' => 'transform', 'config' => ['operation' => 'trim', 'source_field' => 'a']],
                ['step_type' => 'transform', 'config' => ['operation' => 'trim', 'source_field' => 'b']],
            ],
            'connections' => [
                ['source_step_index' => 0, 'target_step_index' => 1],
            ],
        ])->assertCreated();

        $this->assertSame(2, $response->json('data.steps') === null ? 0 : count($response->json('data.steps')));
    }
}
