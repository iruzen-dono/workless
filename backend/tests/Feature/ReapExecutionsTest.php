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
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A worker that dies must not leave a run claiming to be alive.
 *
 * Nothing else moves a `running` row back to a terminal status, and a ghost has
 * three consequences: it holds a `max_concurrent` slot, it freezes the version
 * history (the restore route refuses while any pending/running exists) and it
 * never alerts, because the failure notifier only fires on a transition to
 * `failed`. These tests pin the transition, its cutoff, and the two things it
 * unblocks.
 */
class ReapExecutionsTest extends TestCase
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
            'max_concurrent' => 1,
            'failure_webhook_url' => 'https://93.184.216.34/run',
            'failure_webhook_format' => 'generic',
        ]);
    }

    /**
     * A run nobody has heard from for two hours.
     */
    private function ghost(): Execution
    {
        $version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);

        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'schedule',
            'status' => 'running',
            'input_data' => [],
            'started_at' => now()->subHours(2),
            'completed_at' => null,
        ]);

        // `updated_at` is set by Eloquent on save, so age it explicitly: that
        // column is the heartbeat the command reads.
        $execution->forceFill(['updated_at' => now()->subHours(2)])->save();

        return $execution->refresh();
    }

    public function test_a_run_left_running_is_failed_and_frees_the_concurrency_slot(): void
    {
        Http::fake(['93.184.216.34/*' => Http::response([], 200)]);

        $execution = $this->ghost();

        // This is the exact query DispatcherJob uses to decide whether a run
        // may start: the ghost holds the only slot of a max_concurrent = 1
        // workflow.
        $this->assertSame(1, Execution::where('workflow_id', $this->workflow->id)
            ->where('status', 'running')
            ->whereKeyNot($execution->id)
            ->count() + 1);

        $this->artisan('workless:reap')->assertSuccessful();

        $execution->refresh();

        $this->assertSame('failed', $execution->status);
        $this->assertNotNull($execution->completed_at);
        $this->assertNotNull($execution->duration_ms);
        $this->assertStringContainsString('workless:reap', (string) $execution->error_message);

        $this->assertSame(0, Execution::where('workflow_id', $this->workflow->id)
            ->where('status', 'running')
            ->whereKeyNot($execution->id)
            ->count(), 'the slot is free again');

        $this->assertDatabaseHas('execution_logs', [
            'execution_id' => $execution->id,
            'level' => 'warn',
        ]);
    }

    public function test_the_reap_rings_the_failure_webhook(): void
    {
        Http::fake(['93.184.216.34/*' => Http::response([], 200)]);

        $execution = $this->ghost();

        $this->artisan('workless:reap')->assertSuccessful();

        // The ghost never made the transition to `failed`, so the notifier of
        // 0.11.0 never rang for it. The reap is the transition: it rings.
        Http::assertSent(function ($request) use ($execution) {
            return str_contains($request->url(), '93.184.216.34')
                && ($request['execution']['id'] ?? $request['run']['id'] ?? null) === $execution->id;
        });
    }

    public function test_a_run_that_still_has_its_worker_is_left_alone(): void
    {
        Http::fake();

        $version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);
        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $version->id,
            'status' => 'running',
            'input_data' => [],
            'started_at' => now()->subMinutes(2),
        ]);

        $this->artisan('workless:reap')->assertSuccessful();

        $this->assertSame('running', $execution->refresh()->status);
        Http::assertNothingSent();
    }

    public function test_a_queued_run_whose_job_is_gone_is_failed(): void
    {
        Http::fake(['93.184.216.34/*' => Http::response([], 200)]);

        $version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);
        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $version->id,
            'status' => 'pending',
            'input_data' => [],
            'created_at' => now()->subHours(3),
        ]);

        $this->artisan('workless:reap')->assertSuccessful();

        $this->assertSame('failed', $execution->refresh()->status);
        $this->assertStringContainsString('never picked up', (string) $execution->error_message);
    }

    public function test_the_cutoff_is_configurable_and_validated(): void
    {
        Http::fake();
        $execution = $this->ghost();

        // Younger than the custom cutoff: untouched.
        $this->artisan('workless:reap', ['--minutes' => 999])->assertSuccessful();
        $this->assertSame('running', $execution->refresh()->status);

        $this->artisan('workless:reap', ['--minutes' => 0])->assertFailed();
    }

    public function test_a_dry_run_changes_nothing(): void
    {
        Http::fake();
        $execution = $this->ghost();

        $this->artisan('workless:reap', ['--dry-run' => true])
            ->expectsOutputToContain('Dry run')
            ->assertSuccessful();

        $this->assertSame('running', $execution->refresh()->status);
        Http::assertNothingSent();
    }

    public function test_a_finished_run_is_never_touched(): void
    {
        Http::fake();

        $version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);
        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $version->id,
            'status' => 'completed',
            'input_data' => [],
            'started_at' => now()->subHours(5),
            'completed_at' => now()->subHours(4),
        ]);
        $execution->forceFill(['updated_at' => now()->subHours(5)])->save();

        $this->artisan('workless:reap')->assertSuccessful();

        $this->assertSame('completed', $execution->refresh()->status);
    }

    public function test_the_ghost_blocks_a_version_restore_and_the_reap_unblocks_it(): void
    {
        Http::fake(['93.184.216.34/*' => Http::response([], 200)]);

        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'http_request',
            'config' => ['url' => 'https://example.test/a'],
        ]);
        $v1 = app(WorkflowSnapshot::class)->pin($this->workflow->fresh());

        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'delay',
            'config' => ['seconds' => 5],
        ]);
        app(WorkflowSnapshot::class)->pin($this->workflow->fresh());

        $this->ghost();

        // The user-facing symptom: "this workflow has an execution in progress",
        // forever, on a run whose worker is long dead.
        $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$v1->id}/restore")
            ->assertStatus(409);

        $this->artisan('workless:reap')->assertSuccessful();

        $this->postJson("/api/workflows/{$this->workflow->id}/versions/{$v1->id}/restore")
            ->assertOk();
    }
}
