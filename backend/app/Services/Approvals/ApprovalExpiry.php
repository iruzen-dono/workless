<?php

namespace App\Services\Approvals;

use App\Models\ApprovalRequest;
use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Workflow;
use App\Services\Notifications\FailureNotifier;
use App\Services\Notifications\FailureThreshold;

/**
 * An approval nobody answers must not park the run forever.
 *
 * The request carries its deadline (`expires_at`, written at creation). Past it
 * the run fails with the reason, its log gets a `warn` line, the workflow's
 * failure webhook rings once and the threshold counts it like any other
 * failure. Called by `workless:reap` every five minutes, and by the respond
 * endpoint so that an answer arriving after the deadline is refused with the
 * same outcome instead of waking a dead run.
 */
final class ApprovalExpiry
{
    public function __construct(
        private readonly FailureNotifier $notifier,
        private readonly FailureThreshold $threshold,
    ) {}

    public function expire(ApprovalRequest $request): ?Execution
    {
        $execution = $request->execution;

        if ($request->status !== 'pending' || ! $execution instanceof Execution) {
            return null;
        }

        // The request outlived its run: a run that is no longer paused — the
        // user cancelled it, or something else closed it — is not failed by an
        // expiry. Only the run that is still waiting has an expiry to reap.
        if ($execution->status !== 'paused') {
            return null;
        }

        $hours = $this->ttlHours($request);

        $message = "Approval request #{$request->id} expired after {$hours}h without an answer: "
            .'the run was stopped by workless:reap.';

        $request->update([
            'status' => 'expired',
            'responded_at' => now(),
        ]);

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
            // A run must still be stopped even if its log row cannot be written.
            report($e);
        }

        // The failure notifier only fires on a transition to `failed`; a paused
        // run never made that transition, so it never rang. Ring it now.
        $this->notifier->send($execution->refresh(), $message);

        $workflow = $execution->workflow;

        if ($workflow instanceof Workflow) {
            $this->threshold->evaluate($workflow->refresh(), $execution->refresh());
        }

        return $execution->refresh();
    }

    private function ttlHours(ApprovalRequest $request): int
    {
        if ($request->created_at !== null && $request->expires_at !== null) {
            return max(1, (int) round($request->created_at->diffInHours($request->expires_at)));
        }

        return (int) config('workless.approval_ttl_hours', 72);
    }
}
