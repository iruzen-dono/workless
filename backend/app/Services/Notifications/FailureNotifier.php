<?php

namespace App\Services\Notifications;

use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Schedule;
use App\Models\Workflow;
use App\Services\StepRunner\HttpTargetGuard;
use App\Support\ConnectionFailure;
use App\Support\Outbound;
use Carbon\Carbon;
use Illuminate\Support\Facades\Log;

/**
 * Tells someone a run failed — and when a workflow starts failing in a loop.
 *
 * An engine that only answers when you look at it is a toy: the whole point of
 * `always-on` is that a broken nightly report reaches a human before the human
 * checks. The channel is a webhook configured on the workflow — no account, no
 * key, works with Slack (`text`), Discord (`content`) or anything that takes
 * JSON.
 *
 * Rules, and they are the design:
 * - A notification never changes the outcome of a run. Every failure here is
 *   logged into the run's own log and swallowed; the run stays failed.
 * - The URL is a member-supplied address, so it goes through the same target
 *   guard as every step: a notification endpoint on the instance's private
 *   network needs `WORKLESS_HTTP_ALLOW_PRIVATE`.
 * - The message carries the audit coordinates — run, version, step, error —
 *   because "it broke" without "which definition, which step" is a doorbell.
 * - Two events share the channel: `execution.failed` (one run) and
 *   `workflow.failure_threshold` (the workflow failed N times in X minutes).
 *   The second is not noise on top of the first: a run that fails alone is a
 *   bug, a run that fails every hour is a workflow somebody has to change.
 */
final class FailureNotifier
{
    public function send(Execution $execution, ?string $errorMessage = null): void
    {
        $workflow = $execution->workflow;

        if (! $workflow instanceof Workflow) {
            return;
        }

        $message = $errorMessage ?? $execution->error_message;

        $this->deliver($workflow, $this->payload($execution, $workflow, $message), $execution);
    }

    /**
     * The workflow is not failing, it is broken: N runs in a window.
     *
     * Sent from the run that crosses the threshold, so it carries the last
     * coordinates — the one someone will open first.
     */
    public function sendThreshold(Workflow $workflow, int $failures, int $minutes, ?Execution $last): void
    {
        $this->deliver($workflow, $this->thresholdPayload($workflow, $failures, $minutes, $last), $last);
    }

    /**
     * A schedule that stopped firing.
     *
     * No run happens, so no run-level alert can see it: the only evidence is
     * the gap between what the cron owed and what it delivered. Same channel,
     * third event — the one that catches a dead schedule before the data it
     * produces is missed.
     */
    public function sendMissedSchedule(Workflow $workflow, Schedule $schedule, ?Carbon $since, int $occurrences): void
    {
        $line = sprintf(
            'Schedule "%s" of "%s" missed %d occurrence(s)%s.',
            $schedule->name,
            $workflow->name,
            $occurrences,
            $since === null ? '' : ' since '.$since->toDateTimeString(),
        );

        $url = $this->workflowUrl($workflow);

        $this->deliver($workflow, match ($workflow->failure_webhook_format) {
            'slack' => ['text' => $url === null ? $line : $line."\n".$url],
            'discord' => ['content' => $url === null ? $line : $line."\n".$url],
            default => [
                'event' => 'schedule.missed',
                'workflow' => [
                    'id' => $workflow->id,
                    'name' => $workflow->name,
                ],
                'schedule' => [
                    'id' => $schedule->id,
                    'name' => $schedule->name,
                    'cron_expression' => $schedule->cron_expression,
                    'timezone' => $schedule->timezone ?: 'UTC',
                    'last_run_at' => $schedule->last_run_at,
                ],
                'missed' => [
                    'occurrences' => $occurrences,
                    'since' => $since,
                ],
                'url' => $url,
            ],
        }, null);
    }

    /**
     * One POST, fire and forget. `$logTo` is whichever execution the message
     * belongs to; the note goes into that run's log so the trail stays with the
     * data.
     */
    private function deliver(Workflow $workflow, array $payload, ?Execution $logTo): void
    {
        $url = $workflow->failure_webhook_url;

        if (! is_string($url) || trim($url) === '') {
            return;
        }

        $host = (string) parse_url($url, PHP_URL_HOST);

        if ($refusal = HttpTargetGuard::hostRefusal($host, 'failure_webhook_url')) {
            $this->note($logTo, 'warn', 'Failure notification not sent: '.$refusal);

            return;
        }

        try {
            $response = Outbound::client(10)
                ->acceptJson()
                ->asJson()
                ->post($url, $payload);
        } catch (\Throwable $e) {
            // The endpoint is down, the DNS lied, the TLS handshake timed out:
            // none of it is the engine's problem. The webhook URL is a secret,
            // so the message keeps the cURL line only (ConnectionFailure).
            $this->note($logTo, 'warn', 'Failure notification could not be delivered: '.ConnectionFailure::summary($e));

            return;
        }

        if ($response->failed()) {
            $this->note($logTo, 'warn', 'Failure notification rejected with HTTP '.$response->status().'.');

            return;
        }

        if (! $response->successful()) {
            // 3xx: the endpoint answered with a redirect the notifier refuses to
            // follow — the guard judged the URL, not the address after it.
            $this->note($logTo, 'warn', 'Failure notification answered with a redirect (HTTP '.$response->status().'), not followed.');

            return;
        }

        $this->note($logTo, 'info', 'Failure notification sent to '.$host.'.');
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Execution $execution, Workflow $workflow, ?string $message): array
    {
        // The step result carries the *outcome*; the label and type live on the
        // step it points at. Reading them off the result yields nulls, which is
        // how a notification ends up saying "failed at null".
        $result = $execution->executionStepResults()
            ->where('status', 'failed')
            ->orderByDesc('id')
            ->first();

        $step = $result?->step;

        $text = $this->text($execution, $workflow, $step?->label, $step?->step_type, $message);

        return match ($workflow->failure_webhook_format) {
            'slack' => ['text' => $text],
            'discord' => ['content' => $text],
            default => [
                'event' => 'execution.failed',
                'execution' => [
                    'id' => $execution->id,
                    'workflow_id' => $workflow->id,
                    'workflow_name' => $workflow->name,
                    'version_number' => $execution->workflowVersion?->version_number,
                    'status' => $execution->status,
                    'started_at' => $execution->started_at,
                    'completed_at' => $execution->completed_at,
                    'duration_ms' => $execution->duration_ms,
                    'error_message' => $message,
                ],
                'step' => $step === null ? null : [
                    'id' => $step->id,
                    'label' => $step->label,
                    'step_type' => $step->step_type,
                    'error_message' => $result?->error_message,
                ],
                'url' => $this->runUrl($execution),
            ],
        };
    }

    /**
     * @return array<string, mixed>
     */
    private function thresholdPayload(Workflow $workflow, int $failures, int $minutes, ?Execution $last): array
    {
        $line = sprintf(
            'Workflow "%s" failed %d times in %d minutes (threshold: %s).%s',
            $workflow->name,
            $failures,
            $minutes,
            $workflow->failure_threshold_count ?? '—',
            $last === null ? '' : ' Last: run #'.$last->id.' — '.($last->error_message ?? 'no message'),
        );

        $url = $last === null ? null : $this->runUrl($last);

        return match ($workflow->failure_webhook_format) {
            'slack' => ['text' => $url === null ? $line : $line."\n".$url],
            'discord' => ['content' => $url === null ? $line : $line."\n".$url],
            default => [
                'event' => 'workflow.failure_threshold',
                'workflow' => [
                    'id' => $workflow->id,
                    'name' => $workflow->name,
                ],
                'window' => [
                    'minutes' => $minutes,
                    'failures' => $failures,
                    'threshold' => $workflow->failure_threshold_count,
                ],
                'last_execution' => $last === null ? null : [
                    'id' => $last->id,
                    'status' => $last->status,
                    'error_message' => $last->error_message,
                    'completed_at' => $last->completed_at,
                ],
                'url' => $url,
            ],
        };
    }

    /**
     * One line, the same one in every format: what broke, where, and which
     * definition it was running.
     */
    private function text(Execution $execution, Workflow $workflow, ?string $label, ?string $type, ?string $message): string
    {
        $where = $label ?? $type ?? 'the run';
        $version = $execution->workflowVersion?->version_number;

        $line = sprintf(
            'Run #%d of "%s"%s failed at %s: %s',
            $execution->id,
            $workflow->name,
            $version === null ? '' : ' (v'.$version.')',
            $where,
            $message ?? 'no message',
        );

        $url = $this->runUrl($execution);

        return $url === null ? $line : $line."\n".$url;
    }

    private function runUrl(Execution $execution): ?string
    {
        $base = rtrim((string) config('app.url', ''), '/');

        return $base === '' ? null : $base.'/dashboard/executions/'.$execution->id;
    }

    private function workflowUrl(Workflow $workflow): ?string
    {
        $base = rtrim((string) config('app.url', ''), '/');

        return $base === '' ? null : $base.'/dashboard/workflows/'.$workflow->id;
    }

    private function note(?Execution $execution, string $level, string $message): void
    {
        if ($execution === null) {
            // A threshold alert can cross with no execution in hand (nothing to
            // log into): the server log is still better than silence.
            Log::info('FailureNotifier: '.$message);

            return;
        }

        try {
            ExecutionLog::create([
                'execution_id' => $execution->id,
                'step_id' => null,
                'level' => $level,
                'message' => $message,
                'data' => [],
            ]);
        } catch (\Throwable $e) {
            Log::warning('FailureNotifier could not write to the execution log: '.$e->getMessage());
        }
    }
}
