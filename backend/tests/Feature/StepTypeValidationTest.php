<?php

namespace Tests\Feature;

use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StepTypeValidationTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);
    }

    public function test_creating_a_step_with_an_unknown_type_is_rejected(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $response = $this->postJson("/api/workflows/{$workflow->id}/steps", [
            'step_type' => 'bogus',
            'label' => 'Broken',
        ])->assertStatus(422);

        $response->assertJsonValidationErrors('step_type');
        $this->assertStringContainsString('Accepted:', $response->json('errors.step_type.0'));
        $this->assertSame(0, Step::count());
    }

    public function test_updating_a_step_to_an_unknown_type_is_rejected(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $step = Step::factory()->create(['workflow_id' => $workflow->id, 'step_type' => 'delay']);

        $response = $this->putJson("/api/workflows/{$workflow->id}/steps/{$step->id}", [
            'step_type' => 'bogus',
        ])->assertStatus(422);

        $response->assertJsonValidationErrors('step_type');
        $this->assertSame('delay', $step->fresh()->step_type);
    }

    public function test_importing_a_workflow_with_an_unknown_type_writes_nothing(): void
    {
        $before = Workflow::count();

        $response = $this->postJson('/api/workflows/import', [
            'name' => 'Broken import',
            'steps' => [
                ['step_type' => 'delay', 'label' => 'Fine'],
                ['step_type' => 'bogus', 'label' => 'Broken'],
            ],
            'connections' => [],
        ])->assertStatus(422);

        $response->assertJsonValidationErrors('steps.1.step_type');
        $this->assertSame($before, Workflow::count());
    }

    public function test_a_trigger_type_is_still_accepted(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        // 'schedule' is a trigger, not a runner — the union must accept it.
        $this->postJson("/api/workflows/{$workflow->id}/steps", [
            'step_type' => 'schedule',
            'label' => 'Chaque matin',
        ])->assertCreated();
    }

    public function test_a_step_can_be_read_back_and_a_foreign_step_is_not_found(): void
    {
        // apiResource registered `show` with no method behind it: the endpoint
        // answered 500 for every caller, its own workspace included.
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $step = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'delay',
            'config' => ['delay_seconds' => 0],
        ]);

        $this->getJson("/api/workflows/{$workflow->id}/steps/{$step->id}")
            ->assertOk()
            ->assertJsonPath('data.id', $step->id);

        // A step reached through another workflow is 404 — not 200, not 500.
        $other = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $this->getJson("/api/workflows/{$other->id}/steps/{$step->id}")
            ->assertStatus(404);
    }
}
