<?php

namespace Tests\Feature;

use App\Models\Execution;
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
 * Manual runs take their input as a JSON object, and a caller who sends a bare
 * string must not reach the starter's `array` parameter — that used to be a
 * 500 TypeError instead of an answer.
 */
class ExecuteInputTest extends TestCase
{
    use RefreshDatabase;

    private Workflow $workflow;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);

        Sanctum::actingAs($user);

        $this->workflow = Workflow::factory()->create(['workspace_id' => $workspace->id, 'status' => 'active']);
        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'transform',
            'label' => 'Passthrough',
            'config' => [],
        ]);
    }

    public function test_a_bare_string_input_is_passed_as_text(): void
    {
        $response = $this->postJson("/api/workflows/{$this->workflow->id}/execute", [
            'input' => 'une phrase',
        ])->assertStatus(201);

        $execution = Execution::findOrFail($response->json('data.id'));

        $this->assertSame(['text' => 'une phrase'], $execution->input_data);
    }

    public function test_an_object_input_is_kept_field_by_field(): void
    {
        $response = $this->postJson("/api/workflows/{$this->workflow->id}/execute", [
            'input_data' => ['subject' => 'Un sujet', 'count' => 2],
        ])->assertStatus(201);

        $execution = Execution::findOrFail($response->json('data.id'));

        $this->assertSame(['subject' => 'Un sujet', 'count' => 2], $execution->input_data);
    }

    public function test_a_list_input_is_refused_with_a_field_error(): void
    {
        $this->postJson("/api/workflows/{$this->workflow->id}/execute", [
            'input' => ['a', 'b'],
        ])->assertStatus(422)
            ->assertJsonValidationErrors('input');
    }
}
