<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\Step;
use App\Models\StepConnection;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TemplateTest extends TestCase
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

    public function test_templates_are_listed_without_their_steps(): void
    {
        $response = $this->getJson('/api/templates')->assertOk();

        $this->assertCount(count(config('templates')), $response->json('data'));
        $first = $response->json('data.0');
        $this->assertArrayHasKey('key', $first);
        $this->assertArrayHasKey('name', $first);
        $this->assertArrayHasKey('steps', $first);
        $this->assertArrayNotHasKey('config', $first);
    }

    public function test_a_template_can_be_instantiated_into_the_workspace(): void
    {
        $response = $this->postJson('/api/templates/saas-health-telegram')->assertCreated();

        $workflowId = $response->json('data.id');
        $workflow = Workflow::findOrFail($workflowId);

        $this->assertSame($this->workspace->id, $workflow->workspace_id);
        $this->assertSame('draft', $workflow->status);
        $this->assertSame(3, Step::where('workflow_id', $workflowId)->count());
        $this->assertSame(2, StepConnection::where('workflow_id', $workflowId)->count());
        $this->assertSame(64, strlen($response->json('rev')));

        $detail = $this->getJson("/api/workflows/{$workflowId}")->assertOk();
        $this->assertSame($response->json('rev'), $detail->json('data.rev'));
    }

    public function test_the_ai_triage_template_wires_three_steps_in_order(): void
    {
        $response = $this->postJson('/api/templates/ai-triage')->assertCreated();

        $workflowId = $response->json('data.id');

        $this->assertSame(3, Step::where('workflow_id', $workflowId)->count());
        $this->assertSame(2, StepConnection::where('workflow_id', $workflowId)->count());

        $steps = Step::where('workflow_id', $workflowId)->orderBy('position_x')->get();
        $this->assertSame(['webhook', 'ai', 'discord_message'], $steps->pluck('step_type')->all());
    }

    public function test_an_unknown_template_returns_404(): void
    {
        $this->postJson('/api/templates/nope')->assertNotFound();
    }

    /**
     * The catalog is only useful if every entry can actually become a runnable
     * graph: known step types, unique keys, connections that resolve, no cycle.
     */
    public function test_every_template_is_a_valid_runnable_graph(): void
    {
        $valid = (new StepRunnerService)->validStepTypes();
        $triggers = DispatcherJob::TRIGGER_TYPES;

        foreach (config('templates') as $key => $template) {
            $this->assertNotEmpty($template['name'] ?? null, "Template {$key} has no name");
            $this->assertNotEmpty($template['steps'] ?? [], "Template {$key} has no steps");

            $stepKeys = array_column($template['steps'], 'key');
            $this->assertSame($stepKeys, array_unique($stepKeys), "Template {$key} repeats a step key");

            $edges = [];
            foreach ($template['steps'] as $step) {
                $this->assertTrue(
                    in_array($step['type'], $valid, true),
                    "Template {$key} uses step type '{$step['type']}' with no runner and no trigger exemption"
                );
                $edges[$step['key']] = [];
            }

            foreach ($template['connections'] ?? [] as $connection) {
                $this->assertArrayHasKey($connection['from'], $edges, "Template {$key} connects from an unknown step");
                $this->assertArrayHasKey($connection['to'], $edges, "Template {$key} connects to an unknown step");
                $edges[$connection['from']][] = $connection['to'];
            }

            $this->assertFalse($this->hasCycle($edges), "Template {$key} contains a cycle");

            // Only triggers may have no incoming edge.
            $targets = array_merge(...array_values($edges) ?: [[]]);
            foreach ($template['steps'] as $step) {
                if (! in_array($step['type'], $triggers, true)) {
                    $this->assertContains(
                        $step['key'],
                        $targets,
                        "Template {$key}: step '{$step['key']}' is unreachable"
                    );
                }
            }
        }
    }

    public function test_every_template_can_be_instantiated(): void
    {
        foreach (config('templates') as $key => $template) {
            $response = $this->postJson("/api/templates/{$key}")->assertCreated();
            $workflowId = $response->json('data.id');

            $this->assertSame(count($template['steps']), Step::where('workflow_id', $workflowId)->count(), $key);
            $this->assertSame(count($template['connections']), StepConnection::where('workflow_id', $workflowId)->count(), $key);
        }
    }

    public function test_a_schedule_trigger_does_not_execute_as_a_step(): void
    {
        $workflow = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'status' => 'active',
        ]);

        $trigger = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'schedule',
            'label' => 'Chaque matin',
        ]);
        $work = Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'transform',
            'label' => 'Préparer',
            'config' => ['operation' => 'format', 'template' => 'ok'],
        ]);

        StepConnection::create([
            'workflow_id' => $workflow->id,
            'source_step_id' => $trigger->id,
            'target_step_id' => $work->id,
            'type' => 'success',
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'status' => 'pending',
            'triggered_by' => 'schedule',
            'input_data' => [],
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);
        $execution->refresh();

        $this->assertSame('completed', $execution->status, (string) ($execution->error_message ?? 'no error'));
        $this->assertSame(1, $execution->executionStepResults()->count());
        $this->assertSame($work->id, $execution->executionStepResults()->first()->step_id);
    }

    /**
     * @param  array<string, list<string>>  $edges
     */
    private function hasCycle(array $edges): bool
    {
        $state = [];

        $visit = function (string $node) use (&$visit, &$state, $edges): bool {
            if (($state[$node] ?? 0) === 1) {
                return true;
            }
            if (($state[$node] ?? 0) === 2) {
                return false;
            }

            $state[$node] = 1;
            foreach ($edges[$node] ?? [] as $next) {
                if ($visit($next)) {
                    return true;
                }
            }
            $state[$node] = 2;

            return false;
        };

        foreach (array_keys($edges) as $node) {
            if ($visit($node)) {
                return true;
            }
        }

        return false;
    }
}
