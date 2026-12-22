<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PurgeExecutionsTest extends TestCase
{
    use RefreshDatabase;

    private Workflow $workflow;

    protected function setUp(): void
    {
        parent::setUp();

        $this->workflow = Workflow::factory()->create();
    }

    private function execution(string $status, int $daysAgo): Execution
    {
        $version = WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);

        return Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'workflow_version_id' => $version->id,
            'status' => $status,
            'created_at' => now()->subDays($daysAgo),
            'updated_at' => now()->subDays($daysAgo),
        ]);
    }

    public function test_old_finished_executions_are_deleted_with_their_logs(): void
    {
        $oldCompleted = $this->execution('completed', 40);
        $oldFailed = $this->execution('failed', 40);
        $oldRunning = $this->execution('running', 40);
        $oldPaused = $this->execution('paused', 40);
        $recent = $this->execution('completed', 1);

        DB::table('execution_logs')->insert([
            'execution_id' => $oldCompleted->id,
            'step_id' => null,
            'level' => 'info',
            'message' => 'older than the window',
            'data' => json_encode([]),
            'created_at' => now()->subDays(40),
            'updated_at' => now()->subDays(40),
        ]);

        $this->artisan('workless:purge-executions', ['--days' => 30])->assertSuccessful();

        $this->assertNull(Execution::find($oldCompleted->id));
        $this->assertNull(Execution::find($oldFailed->id));
        $this->assertSame(0, DB::table('execution_logs')->count());

        $this->assertNotNull(Execution::find($oldRunning->id), 'A running execution must never be purged');
        $this->assertNotNull(Execution::find($oldPaused->id), 'A paused (waiting for approval) execution must survive');
        $this->assertNotNull(Execution::find($recent->id));
    }

    public function test_effect_claims_follow_the_run_they_belong_to(): void
    {
        $old = $this->execution('completed', 40);
        $recent = $this->execution('completed', 1);

        foreach ([[$old, 40], [$recent, 1]] as [$execution, $days]) {
            DB::table('effect_claims')->insert([
                'effect_key' => $execution->id.':99:1',
                'kind' => 'email',
                'execution_id' => $execution->id,
                'step_id' => null,
                'pass' => 1,
                'created_at' => now()->subDays($days),
            ]);
        }

        $this->artisan('workless:purge-executions', ['--days' => 30])->assertSuccessful();

        // No foreign key links the ledger to the execution: if the purge does
        // not delete it, the table grows on rows that no longer exist (#160).
        $this->assertSame(0, DB::table('effect_claims')->where('execution_id', $old->id)->count());
        $this->assertSame(1, DB::table('effect_claims')->where('execution_id', $recent->id)->count(), 'a recent claim is the evidence of a recent send');
    }

    public function test_dry_run_deletes_nothing(): void
    {
        $old = $this->execution('completed', 40);

        $this->artisan('workless:purge-executions', ['--days' => 30, '--dry-run' => true])
            ->expectsOutputToContain('Would delete 1 execution')
            ->assertSuccessful();

        $this->assertNotNull(Execution::find($old->id));
    }

    public function test_retention_zero_disables_the_purge(): void
    {
        $old = $this->execution('completed', 400);

        $this->artisan('workless:purge-executions', ['--days' => 0])->assertSuccessful();

        $this->assertNotNull(Execution::find($old->id));
    }

    public function test_a_pinned_execution_survives_the_purge(): void
    {
        // Retention is scheduled, silent and irreversible. Pinning is the only
        // thing that keeps the engine's own promise — a run can be proven later —
        // from being deleted by a cron job.
        $pinned = $this->execution('completed', 400);
        $pinned->update(['pinned_at' => now()->subDays(399), 'pin_note' => 'the invoice run']);

        $loose = $this->execution('completed', 400);

        $this->artisan('workless:purge-executions', ['--days' => 30])
            ->expectsOutputToContain('1 pinned execution(s) were kept')
            ->assertSuccessful();

        $this->assertNotNull(Execution::find($pinned->id), 'a pinned run must not be purged');
        $this->assertNull(Execution::find($loose->id), 'an unpinned run of the same age must be purged');
    }

    public function test_the_dry_run_says_how_many_pinned_runs_it_would_keep(): void
    {
        $pinned = $this->execution('completed', 40);
        $pinned->update(['pinned_at' => now()]);

        $this->artisan('workless:purge-executions', ['--days' => 30, '--dry-run' => true])
            ->expectsOutputToContain('Would delete 0 execution')
            ->expectsOutputToContain('1 pinned execution(s) would be kept')
            ->assertSuccessful();

        $this->assertNotNull(Execution::find($pinned->id));
    }

    public function test_the_schedule_is_registered(): void
    {
        $commands = collect(Artisan::all())->keys();
        $this->assertTrue($commands->contains('workless:purge-executions'));
    }
}
