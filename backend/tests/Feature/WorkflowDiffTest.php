<?php

namespace Tests\Feature;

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
 * What changed between two pinned definitions — the question a reader asks after
 * an incident, next to "these two runs diverged, where?".
 */
class WorkflowDiffTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($user);
    }

    /**
     * @param  array<string, mixed>  $definition
     */
    private function version(Workflow $workflow, int $number, array $definition): WorkflowVersion
    {
        return WorkflowVersion::create([
            'workflow_id' => $workflow->id,
            'version_number' => $number,
            'definition' => $definition,
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $steps
     * @param  list<array<string, mixed>>  $connections
     * @return array<string, mixed>
     */
    private function definition(array $steps, array $connections = []): array
    {
        return ['steps' => $steps, 'connections' => $connections];
    }

    public function test_it_reports_added_removed_and_changed_steps(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $from = $this->version($workflow, 1, $this->definition([
            ['id' => 10, 'label' => 'Fetch', 'step_type' => 'http_request', 'config' => ['url' => 'https://a.test', 'timeout' => 5]],
            ['id' => 11, 'label' => 'Notify', 'step_type' => 'slack_message', 'config' => ['text' => 'done']],
            ['id' => 12, 'label' => 'Old step', 'step_type' => 'delay', 'config' => ['delay_seconds' => 2]],
        ]));

        $to = $this->version($workflow, 2, $this->definition([
            ['id' => 10, 'label' => 'Fetch the invoice', 'step_type' => 'http_request', 'config' => ['url' => 'https://b.test', 'timeout' => 5]],
            ['id' => 11, 'label' => 'Notify', 'step_type' => 'slack_message', 'config' => ['text' => 'done']],
            ['id' => 13, 'label' => 'Archive', 'step_type' => 'file_upload', 'config' => ['path' => 'archive/']],
        ]));

        $response = $this->getJson("/api/workflows/{$workflow->id}/versions/{$from->id}/diff/{$to->id}")->assertOk();

        $response->assertJsonPath('data.summary.steps_added', 1)
            ->assertJsonPath('data.summary.steps_removed', 1)
            ->assertJsonPath('data.summary.steps_changed', 1)
            ->assertJsonPath('data.from.version_number', 1)
            ->assertJsonPath('data.to.version_number', 2);

        $this->assertSame(13, $response->json('data.steps.added.0.id'));
        $this->assertSame(12, $response->json('data.steps.removed.0.id'));

        $changed = $response->json('data.steps.changed.0');
        $this->assertSame(10, $changed['id']);
        $this->assertSame('Fetch the invoice', $changed['fields']['label']['to']);
        $this->assertSame('https://a.test', $changed['fields']['config']['url']['from']);
        $this->assertSame('https://b.test', $changed['fields']['config']['url']['to']);
        // `timeout` did not move, so it is not in the diff.
        $this->assertArrayNotHasKey('timeout', $changed['fields']['config']);
    }

    public function test_it_reports_connections_that_appeared_or_disappeared(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $steps = [
            ['id' => 10, 'label' => 'A', 'step_type' => 'http_request', 'config' => []],
            ['id' => 11, 'label' => 'B', 'step_type' => 'delay', 'config' => []],
            ['id' => 12, 'label' => 'C', 'step_type' => 'transform', 'config' => []],
        ];

        $from = $this->version($workflow, 1, $this->definition($steps, [
            ['from_step_id' => 10, 'to_step_id' => 11],
        ]));

        $to = $this->version($workflow, 2, $this->definition($steps, [
            ['from_step_id' => 10, 'to_step_id' => 12],
        ]));

        $response = $this->getJson("/api/workflows/{$workflow->id}/versions/{$from->id}/diff/{$to->id}")->assertOk();

        $response->assertJsonPath('data.connections.added.0.from_step_id', 10)
            ->assertJsonPath('data.connections.added.0.to_step_id', 12)
            ->assertJsonPath('data.connections.removed.0.to_step_id', 11)
            ->assertJsonPath('data.summary.connections_added', 1)
            ->assertJsonPath('data.summary.connections_removed', 1);
    }

    public function test_identical_definitions_produce_an_empty_diff(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $definition = $this->definition([
            ['id' => 10, 'label' => 'Only', 'step_type' => 'delay', 'config' => ['delay_seconds' => 1]],
        ]);

        $from = $this->version($workflow, 1, $definition);
        $to = $this->version($workflow, 2, $definition);

        $response = $this->getJson("/api/workflows/{$workflow->id}/versions/{$from->id}/diff/{$to->id}")->assertOk();

        $response->assertJsonPath('data.summary.steps_added', 0)
            ->assertJsonPath('data.summary.steps_removed', 0)
            ->assertJsonPath('data.summary.steps_changed', 0)
            ->assertJsonPath('data.steps.changed', []);
    }

    public function test_a_version_from_another_workflow_is_not_found(): void
    {
        $mine = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $other = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $mineVersion = $this->version($mine, 1, $this->definition([
            ['id' => 10, 'label' => 'A', 'step_type' => 'delay', 'config' => []],
        ]));
        $otherVersion = $this->version($other, 1, $this->definition([
            ['id' => 20, 'label' => 'B', 'step_type' => 'delay', 'config' => []],
        ]));

        $this->getJson("/api/workflows/{$mine->id}/versions/{$mineVersion->id}/diff/{$otherVersion->id}")
            ->assertStatus(404);
    }
}
