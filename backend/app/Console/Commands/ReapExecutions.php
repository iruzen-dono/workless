<?php

namespace App\Console\Commands;

use App\Models\ApprovalRequest;
use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Workflow;
use App\Services\Approvals\ApprovalExpiry;
use App\Services\Notifications\FailureNotifier;
use App\Services\Notifications\FailureThreshold;
use Carbon\Carbon;
use Illuminate\Console\Command;

/**
 * Marks an execution whose worker disappeared as failed.
 *
 * Nothing else in the engine moves a `running` row back to a terminal status: a
 * worker killed mid-step (deploy, OOM, restart) leaves the execution claiming to
 * be alive forever, and that ghost has three consequences nobody sees:
 *
 * - it holds one of the workflow's `max_concurrent` slots, so every later run
 *   waits, then fails with "check for an execution left running";
 * - `WorkflowVersionController` refuses to restore a version while any
 *   `pending`/`running` execution exists, so the history is frozen;
 * - analytics counts it as active indefinitely, and the failure notifier never
 *   fires because the run never reaches `failed`.
 *
 * The command is the missing transition. It never guesses: the cutoff has to be
 * larger than the longest a step may legitimately hold the row
 * (`WORKLESS_STEP_BUDGET`, 540 s), which is why the default is 30 minutes.
 */
class ReapExecutions extends Command
{
    protected $signature = 'workless:reap
        {--minutes= : Override the running cutoff (WORKLESS_REAP_MINUTES)}
        {--pending-minutes= : Override the queued cutoff (WORKLESS_REAP_PENDING_MINUTES)}
        {--dry-run : List the executions that would be reaped, change nothing}';

    protected $description = 'Fail executions whose worker died, whose job is gone or whose approval expired: they block a slot, a restore and the analytics, and never alert.';

    public function handle(): int
    {
        $minutes = $this->option('minutes') !== null
            ? (int) $this->option('minutes')
            : (int) config('workless.reap_minutes', 30);

        $pendingMinutes = $this->option('pending-minutes') !== null
            ? (int) $this->option('pending-minutes')
            : (int) config('workless.reap_pending_minutes', 60);

        if ($minutes < 1 || $pendingMinutes < 1) {
            $this->error('Both cutoffs must be at least one minute.');

            return self::FAILURE;
        }

        $runningCutoff = now()->subMinutes($minutes);
        $pendingCutoff = now()->subMinutes($pendingMinutes);

        // `updated_at` is the heartbeat: the dispatcher writes the row when it
        // starts, at each step boundary and on completion. A step legitimately
        // holds it for up to WORKLESS_STEP_BUDGET (540 s), well under the
        // default cutoff.
        $ghosts = Execution::query()
            ->where('status', 'running')
            ->where('updated_at', '<', $runningCutoff)
            ->orderBy('id')
            ->get();

        // A queued run whose job was dropped never starts: the row stays
        // `pending` with no worker to pick it up.
        $orphans = Execution::query()
            ->where('status', 'pending')
            ->where('created_at', '<', $pendingCutoff)
            ->orderBy('id')
            ->get();

        // An approval nobody answered: the request carries its deadline and the
        // run waits in `paused`, which no other rule of this command looks at.
        // The run has to still be paused: a request left pending by a run that
        // was cancelled is closed by the cancel endpoint, not by an expiry.
        $expired = ApprovalRequest::query()
            ->where('status', 'pending')
            ->whereNotNull('expires_at')
            ->where('expires_at', '<', now())
            ->whereHas('execution', fn ($q) => $q->where('status', 'paused'))
            ->orderBy('id')
            ->get();

        if ($ghosts->isEmpty() && $orphans->isEmpty() && $expired->isEmpty()) {
            $this->info("Nothing to reap: no execution left running for {$minutes} min, pending for {$pendingMinutes} min, or waiting on an expired approval.");

            return self::SUCCESS;
        }

        $dry = (bool) $this->option('dry-run');

        // Plain arrays: `merge()` on an Eloquent collection asks each item for
        // its key, and a row of cells has none.
        $rows = $ghosts->map(fn (Execution $e) => [
            $e->id,
            $e->workflow_id,
            $e->status,
            $e->updated_at?->diffForHumans(),
            $dry ? 'would fail' : 'fail',
        ])->all();

        $rows = array_merge($rows, $orphans->map(fn (Execution $e) => [
            $e->id,
            $e->workflow_id,
            $e->status,
            $e->created_at?->diffForHumans(),
            $dry ? 'would fail' : 'fail',
        ])->all());

        foreach ($expired as $approval) {
            $pausedRun = $approval->execution;

            $rows[] = [
                $approval->execution_id,
                $pausedRun instanceof Execution ? $pausedRun->workflow_id : null,
                'paused',
                $approval->expires_at !== null ? Carbon::parse($approval->expires_at)->diffForHumans() : null,
                $dry ? 'would fail' : 'fail',
            ];
        }

        $this->table(['id', 'workflow', 'status', 'since', 'action'], $rows);

        if ($dry) {
            $this->info('Dry run: nothing was written.');

            return self::SUCCESS;
        }

        $reaped = 0;

        foreach ($ghosts as $execution) {
            $this->reap(
                $execution,
                "Execution #{$execution->id} was still running {$minutes} minutes after its last sign of life: "
                .'its worker disappeared before finishing (deploy, restart or crash). Marked failed by workless:reap.'
            );
            $reaped++;
        }

        foreach ($orphans as $execution) {
            $this->reap(
                $execution,
                "Execution #{$execution->id} waited {$pendingMinutes} minutes in the queue and was never picked up: "
                .'its job is gone (queue flushed or worker removed). Marked failed by workless:reap.'
            );
            $reaped++;
        }

        foreach ($expired as $approval) {
            if (app(ApprovalExpiry::class)->expire($approval) !== null) {
                $reaped++;
            }
        }

        $this->info("Reaped {$reaped} execution(s).");

        return self::SUCCESS;
    }

    private function reap(Execution $execution, string $message): void
    {
        $execution->update([
            'status' => 'failed',
            'completed_at' => now(),
            'resume_step_id' => null,
            'duration_ms' => $execution->started_at
                ? (int) now()->diffInMilliseconds($execution->started_at, true)
                : null,
            'error_message' => $message,
        ]);

        try {
            ExecutionLog::create([
                'execution_id' => $execution->id,
                'step_id' => null,
                'level' => 'warn',
                'message' => $message,
                'data' => [],
            ]);
        } catch (\Throwable $e) {
            // A run must still be reaped even if its log row cannot be written.
            report($e);
        }

        // The failure notifier only fires on a transition to `failed`; the ghost
        // never made that transition, so it never rang. Ring it now, with the
        // same audit coordinates the engine sends for an ordinary failure.
        app(FailureNotifier::class)->send($execution->refresh(), $message);

        // A workflow whose runs keep dying leaves ghosts too: the reaped run
        // counts towards its threshold like any other failure.
        $workflow = $execution->workflow;

        if ($workflow instanceof Workflow) {
            app(FailureThreshold::class)->evaluate($workflow->refresh(), $execution->refresh());
        }
    }
}
