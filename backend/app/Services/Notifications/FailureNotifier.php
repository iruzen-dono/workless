<?php

namespace App\Services\Notifications;

use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Workflow;
use App\Services\StepRunner\HttpTargetGuard;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Tells someone a run failed.
 *
 * An engine that only answers when you look at it is a toy: the whole point of
 * `always-on` is that a broken nightly report reaches a human before the human
 * checks. The channel is a webhook configured on the workflow — no account, no
 * key, works with Slack (`text`), Discord (`content`) or anything that takes
 * JSON.
 *
 * Three rules, and they are the design:
 * - A notification never changes the outcome of a run. Every failure here is
 *   logged into the run's own log and swallowed; the run stays failed.
 * - The URL is a member-supplied address, so it goes through the same target
 *   guard as every step: a notification endpoint on the instance's private
 *   network needs `WORKLESS_HTTP_ALLOW_PRIVATE`.
 * - The message carries the audit coordinates — run, version, step, error —
 *   because "it broke" without "which definition, which step" is a doorbell.
 */
final class FailureNotifier
{
    public function send(Execution $execution, ?string $errorMessage = null): void
    {
        $workflow = $execution->workflow;

        if (! $workflow instanceof Workflow) {
            return;
        }

        $url = $workflow->failure_webhook_url;

        if (! is_string($url) || trim($url) === '') {
            return;
        }

        $host = (string) parse_url($url, PHP_URL_HOST);

        if ($refusal = HttpTargetGuard::hostRefusal($host, 'failure_webhook_url')) {
            $this->note($execution, 'warn', 'Failure notification not sent: '.$refusal);

            return;
        }

        $message = $errorMessage ?? $execution->error_message;

        try {
            $response = Http::timeout(10)
                ->acceptJson()
                ->asJson()
                ->post($url, $this->payload($execution, $workflow, $message));
        } catch (\Throwable $e) {
            // The endpoint is down, the DNS lied, the TLS handshake timed out:
            // none of it is the run's problem.
            $this->note($execution, 'warn', 'Failure notification could not be delivered: '.$e->getMessage());

            return;
        }

        if ($response->failed()) {
            $this->note($execution, 'warn', 'Failure notification rejected with HTTP '.$response->status().'.');

            return;
        }

        $this->note($execution, 'info', 'Failure notification sent to '.$host.'.');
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

    private function note(Execution $execution, string $level, string $message): void
    {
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
