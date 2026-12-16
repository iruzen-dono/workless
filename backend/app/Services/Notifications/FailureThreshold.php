<?php

namespace App\Services\Notifications;

use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Workflow;
use Carbon\Carbon;

/**
 * "This workflow fails N times in X minutes" — the question the per-run alert
 * cannot answer.
 *
 * A single `execution.failed` is a bug somebody debugs. The same notification
 * every twenty minutes is a workflow nobody has fixed: at that point the useful
 * signal is the rate, not the run. The rule is evaluated **on the run that
 * crosses it**, so there is no sweep to schedule and no window to keep warm:
 * after a failure has been recorded, count the failures of the same workflow in
 * the last X minutes.
 *
 * One alert per window (`failure_threshold_alerted_at`), because a workflow
 * that fails forty times must not send forty messages.
 */
final class FailureThreshold
{
    public function evaluate(Workflow $workflow, Execution $last): void
    {
        $count = $workflow->failure_threshold_count;

        // Below two there is no "storm": that is just the per-run alert.
        if ($count === null || $count < 2) {
            return;
        }

        $minutes = $workflow->failure_threshold_minutes ?? 60;

        if ($minutes < 1) {
            return;
        }

        $windowStart = now()->subMinutes($minutes);

        $failures = Execution::query()
            ->where('workflow_id', $workflow->id)
            ->where('status', 'failed')
            ->whereNotNull('completed_at')
            ->where('completed_at', '>=', $windowStart)
            ->count();

        if ($failures < $count) {
            return;
        }

        /** @var Carbon|null $lastAlert */
        $lastAlert = $workflow->failure_threshold_alerted_at;

        if ($lastAlert !== null && $lastAlert->gte($windowStart)) {
            return;
        }

        // No channel, no alert. Stamping the cooldown here would burn the window
        // on a message nobody received — and the operator would only learn it
        // from a silence they cannot see. Leave the window open, say so on the
        // run that crossed it.
        $url = $workflow->failure_webhook_url;

        if (! is_string($url) || trim($url) === '') {
            $this->note($last, "Failure threshold reached ({$failures} in {$minutes} min) but the workflow has no "
                .'failure_webhook_url: nothing was sent, and the window stays open.');

            return;
        }

        // Written before the HTTP call: two workers finishing at the same
        // second must not both ring.
        $workflow->forceFill(['failure_threshold_alerted_at' => now()])->save();

        app(FailureNotifier::class)->sendThreshold($workflow, $failures, $minutes, $last);
    }

    /**
     * A line in the run's own log — the only place the operator will look when
     * they wonder why a threshold they armed never rang.
     */
    private function note(Execution $execution, string $message): void
    {
        try {
            ExecutionLog::create([
                'execution_id' => $execution->id,
                'step_id' => null,
                'level' => 'warn',
                'message' => $message,
                'data' => [],
            ]);
        } catch (\Throwable $e) {
            report($e);
        }
    }
}
