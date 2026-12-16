<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Models\Workspace;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * "This workflow fails 4 times in 10 minutes" is a different fact from "this
 * run failed" — and it is the one that makes somebody change the workflow.
 *
 * The rule lives on the workflow (count + window), is evaluated on the run that
 * crosses it (no sweep to schedule), and rings the same webhook as 0.11.0.
 * These tests pin the arithmetic, the cooldown, and the fact that a run keeps
 * its outcome.
 */
class FailureThresholdTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workflow $workflow;

    private WorkflowVersion $version;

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
            'failure_webhook_url' => 'https://93.184.216.34/run',
            'failure_webhook_format' => 'generic',
        ]);

        $this->version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);

        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'ai',
            'label' => 'Call the model',
            'config' => [
                'provider' => 'openai',
                'prompt' => 'Hello',
                'api_key' => 'sk-test',
            ],
        ]);

        // The model endpoint is down for the whole test: every run fails.
        Http::fake([
            'api.openai.com/*' => Http::response(['error' => ['message' => 'upstream down']], 500),
            '93.184.216.34/*' => Http::response('', 200),
        ]);
    }

    private function failOne(): Execution
    {
        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $this->version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => [],
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        return $execution->refresh();
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function hookEvents(): array
    {
        return collect(Http::recorded())
            ->map(fn ($pair) => $pair[0])
            ->filter(fn ($request) => str_contains($request->url(), '93.184.216.34'))
            ->map(fn ($request) => $request->data())
            ->values()
            ->all();
    }

    public function test_a_workflow_with_no_threshold_never_rings_one(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->assertSame('failed', $this->failOne()->status);
        }

        $events = $this->hookEvents();
        $threshold = array_filter($events, fn ($e) => ($e['event'] ?? null) === 'workflow.failure_threshold');

        $this->assertCount(0, $threshold);
        $this->assertCount(5, array_filter($events, fn ($e) => ($e['event'] ?? null) === 'execution.failed'));
    }

    public function test_two_failures_under_a_threshold_of_three_ring_only_the_per_run_alert(): void
    {
        $this->workflow->update(['failure_threshold_count' => 3, 'failure_threshold_minutes' => 10]);

        $this->failOne();
        $this->failOne();

        $events = array_column($this->hookEvents(), 'event');

        $this->assertSame(['execution.failed', 'execution.failed'], $events);
    }

    public function test_the_third_failure_in_the_window_rings_the_threshold_once(): void
    {
        $this->workflow->update(['failure_threshold_count' => 3, 'failure_threshold_minutes' => 10]);

        $this->failOne();
        $this->failOne();
        $last = $this->failOne();

        $events = $this->hookEvents();

        $threshold = array_values(array_filter($events, fn ($e) => ($e['event'] ?? null) === 'workflow.failure_threshold'));

        $this->assertCount(1, $threshold, 'one threshold alert, not one per failure');

        $alert = $threshold[0];
        $this->assertSame(3, $alert['window']['failures']);
        $this->assertSame(10, $alert['window']['minutes']);
        $this->assertSame(3, $alert['window']['threshold']);
        $this->assertSame($this->workflow->name, $alert['workflow']['name']);
        $this->assertSame($last->id, $alert['last_execution']['id']);
        $this->assertStringContainsString('upstream down', (string) $alert['last_execution']['error_message']);

        // The run is still failed: the notification never decides the outcome.
        $this->assertSame('failed', $last->status);
    }

    public function test_the_fourth_failure_in_the_same_window_does_not_ring_again(): void
    {
        $this->workflow->update(['failure_threshold_count' => 3, 'failure_threshold_minutes' => 10]);

        for ($i = 0; $i < 4; $i++) {
            $this->failOne();
        }

        $threshold = array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'workflow.failure_threshold');

        $this->assertCount(1, $threshold);
    }

    public function test_an_alert_outside_the_window_lets_the_next_breach_ring(): void
    {
        $this->workflow->update([
            'failure_threshold_count' => 2,
            'failure_threshold_minutes' => 10,
            // The last alert is older than the window: it no longer mutes.
            'failure_threshold_alerted_at' => now()->subHours(2),
        ]);

        $this->failOne();
        $this->failOne();

        $threshold = array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'workflow.failure_threshold');

        $this->assertCount(1, $threshold);
        $this->assertNotNull($this->workflow->refresh()->failure_threshold_alerted_at);
    }

    public function test_a_failure_older_than_the_window_does_not_count(): void
    {
        $this->workflow->update(['failure_threshold_count' => 2, 'failure_threshold_minutes' => 10]);

        // One old failure, outside the window, then one fresh: still under 2.
        $old = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $this->version->id,
            'status' => 'failed',
            'input_data' => [],
            'started_at' => now()->subHours(3),
            'completed_at' => now()->subHours(3),
        ]);
        $old->forceFill(['updated_at' => now()->subHours(3)])->save();

        $this->failOne();

        $threshold = array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'workflow.failure_threshold');

        $this->assertCount(0, $threshold);
    }

    public function test_the_slack_format_carries_the_count_in_one_line(): void
    {
        $this->workflow->update([
            'failure_threshold_count' => 2,
            'failure_threshold_minutes' => 15,
            'failure_webhook_format' => 'slack',
        ]);

        $this->failOne();
        $this->failOne();

        $slack = collect($this->hookEvents())
            ->first(fn ($e) => str_contains((string) ($e['text'] ?? ''), 'failed 2 times in 15 minutes'));

        $this->assertNotNull($slack, 'the slack line names the count and the window');
        $this->assertStringContainsString($this->workflow->name, $slack['text']);
    }

    public function test_the_api_accepts_the_threshold_and_refuses_a_count_below_two(): void
    {
        $this->putJson("/api/workflows/{$this->workflow->id}", [
            'failure_threshold_count' => 5,
            'failure_threshold_minutes' => 30,
        ])->assertOk();

        $fresh = $this->workflow->refresh();
        $this->assertSame(5, $fresh->failure_threshold_count);
        $this->assertSame(30, $fresh->failure_threshold_minutes);

        $this->putJson("/api/workflows/{$this->workflow->id}", [
            'failure_threshold_count' => 1,
            'failure_threshold_minutes' => 30,
        ])->assertStatus(422);
    }

    public function test_a_threshold_armed_without_a_webhook_does_not_burn_the_window(): void
    {
        // The builder lets you set the threshold and leave the URL empty: the
        // rule fires, there is no channel, and the old code stamped the cooldown
        // anyway — a silence nobody could see.
        $this->workflow->update([
            'failure_webhook_url' => null,
            'failure_threshold_count' => 2,
            'failure_threshold_minutes' => 60,
        ]);

        $this->failOne();
        $last = $this->failOne();

        $this->assertNull(
            $this->workflow->refresh()->failure_threshold_alerted_at,
            'the window stays open: nothing was sent'
        );

        $this->assertDatabaseHas('execution_logs', [
            'execution_id' => $last->id,
            'level' => 'warn',
        ]);

        $this->assertCount(0, $this->hookEvents());
    }

    public function test_adding_the_webhook_later_rings_immediately(): void
    {
        $this->workflow->update([
            'failure_webhook_url' => null,
            'failure_threshold_count' => 2,
            'failure_threshold_minutes' => 60,
        ]);

        $this->failOne();
        $this->failOne();

        // The operator reads the warn line, adds the channel, the next failure
        // must ring — the previous crossings did not consume the window.
        $this->workflow->update(['failure_webhook_url' => 'https://93.184.216.34/run']);

        $this->failOne();

        $threshold = array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'workflow.failure_threshold');

        $this->assertCount(1, $threshold);
        $this->assertNotNull($this->workflow->refresh()->failure_threshold_alerted_at);
    }

    public function test_half_a_threshold_is_refused(): void
    {
        // A window without a count can never fire: the API refuses half a rule
        // instead of storing a setting that does nothing.
        $this->putJson("/api/workflows/{$this->workflow->id}", [
            'failure_threshold_minutes' => 30,
        ])->assertStatus(422);

        $this->putJson("/api/workflows/{$this->workflow->id}", [
            'failure_threshold_count' => 3,
        ])->assertStatus(422);

        $this->putJson("/api/workflows/{$this->workflow->id}", [
            'failure_threshold_count' => 3,
            'failure_threshold_minutes' => 30,
        ])->assertOk();

        $fresh = $this->workflow->refresh();
        $this->assertSame(3, $fresh->failure_threshold_count);
        $this->assertSame(30, $fresh->failure_threshold_minutes);

        // Disarming the pair is still allowed.
        $this->putJson("/api/workflows/{$this->workflow->id}", [
            'failure_threshold_count' => null,
            'failure_threshold_minutes' => null,
        ])->assertOk();

        $this->assertNull($this->workflow->refresh()->failure_threshold_count);
    }
}
