<?php

namespace App\Http\Controllers;

use App\Console\Commands\Heartbeat;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

/**
 * Prometheus scrape target.
 *
 * Deliberately unauthenticated: a scraper should not need a token, and
 * everything here is an aggregate count — no workspace name, no workflow name,
 * no payload. If that is still too much on a public instance, set
 * WORKLESS_METRICS_ENABLED=false and the route answers 404.
 */
class MetricsController extends Controller
{
    public function __invoke(Request $request): Response
    {
        abort_unless((bool) config('workless.metrics.enabled', true), 404);

        $lines = [
            '# HELP workless_up 1 when the API answers',
            '# TYPE workless_up gauge',
            'workless_up 1',
        ];

        $lines = array_merge($lines, $this->counts('workless_workflows_total', 'workflows', 'status'));
        $lines = array_merge($lines, $this->counts('workless_executions_total', 'executions', 'status'));
        $lines = array_merge($lines, $this->counts('workless_schedules_total', 'schedules', 'is_active', [
            '1' => 'active',
            '0' => 'inactive',
        ]));

        // The scheduler cannot report its own death: it is what would report.
        // `workless:heartbeat` writes this timestamp every minute, and the alert
        // lives outside the process (`time() - ts > 300`). Needs a cache store
        // shared with the scheduler; 0 means "never ticked since the cache was
        // cleared", not "ticked at the epoch".
        $beat = cache()->get(Heartbeat::KEY);
        $lines[] = '# HELP workless_heartbeat_timestamp Unix time of the last scheduler tick';
        $lines[] = '# TYPE workless_heartbeat_timestamp gauge';
        $lines[] = 'workless_heartbeat_timestamp '.($beat === null ? 0 : (int) $beat);

        $pending = DB::table('jobs')->count();
        $lines[] = '# HELP workless_queue_pending Jobs waiting for a worker';
        $lines[] = '# TYPE workless_queue_pending gauge';
        $lines[] = 'workless_queue_pending '.$pending;

        $failed = DB::table('failed_jobs')->count();
        $lines[] = '# HELP workless_queue_failed Jobs that exhausted their attempts';
        $lines[] = '# TYPE workless_queue_failed gauge';
        $lines[] = 'workless_queue_failed '.$failed;

        $codeStep = config('workless.code_step.enabled') ? 1 : 0;
        $lines[] = '# HELP workless_code_step_enabled 1 when the code step is allowed on this instance';
        $lines[] = '# TYPE workless_code_step_enabled gauge';
        $lines[] = 'workless_code_step_enabled '.$codeStep;

        $lines = array_merge($lines, $this->durationHistogram());

        return response(implode("\n", $lines)."\n", 200, [
            'Content-Type' => 'text/plain; version=0.0.4; charset=utf-8',
        ]);
    }

    /**
     * `table` and `column` are literals written in this file, never user input.
     *
     * @param  array<string, string>  $labels  raw value => label value
     * @return list<string>
     */
    private function counts(string $metric, string $table, string $column, array $labels = []): array
    {
        $rows = DB::table($table)
            ->select($column, DB::raw('count(*) as aggregate'))
            ->groupBy($column)
            ->get();

        $lines = [
            '# HELP '.$metric.' Rows per '.$column,
            '# TYPE '.$metric.' gauge',
        ];

        foreach ($rows as $row) {
            $raw = (string) $row->{$column};
            $label = $labels[$raw] ?? $raw;

            $lines[] = sprintf('%s{%s="%s"} %d', $metric, $column, $label, (int) $row->aggregate);
        }

        return $lines;
    }

    /**
     * How long finished runs take, as a Prometheus histogram.
     *
     * The four alerts in docs/operations.md all answer "is it broken"; none of
     * them answers "is it slower than it was". A histogram is the only shape
     * that lets the scraper run `histogram_quantile` over a rate window and
     * compare today's p95 with last week's, without this process remembering
     * anything.
     *
     * Cumulative over every finished execution, so it is monotonic and behaves
     * like a counter even though it is recomputed on each scrape. `failed` is
     * excluded on purpose: a failed run's duration measures how long the
     * failure took, and mixing it in flatters the p95.
     *
     * @return list<string>
     */
    private function durationHistogram(): array
    {
        $buckets = [0.1, 0.5, 1, 5, 15, 60, 300];

        $selects = ['count(*) as total', 'coalesce(sum(duration_ms), 0) as total_ms'];

        foreach ($buckets as $seconds) {
            $milliseconds = (int) round($seconds * 1000);
            $selects[] = "sum(case when duration_ms <= {$milliseconds} then 1 else 0 end) as le_{$milliseconds}";
        }

        $row = DB::table('executions')
            ->whereIn('status', ['completed', 'completed_with_errors'])
            ->whereNotNull('duration_ms')
            ->selectRaw(implode(', ', $selects))
            ->first();

        $total = (int) ($row->total ?? 0);

        $lines = [
            '# HELP workless_execution_duration_seconds How long finished runs take, cumulative',
            '# TYPE workless_execution_duration_seconds histogram',
        ];

        foreach ($buckets as $seconds) {
            $milliseconds = (int) round($seconds * 1000);
            $lines[] = sprintf(
                'workless_execution_duration_seconds_bucket{le="%s"} %d',
                rtrim(rtrim(number_format($seconds, 3, '.', ''), '0'), '.'),
                (int) ($row->{"le_{$milliseconds}"} ?? 0),
            );
        }

        $lines[] = sprintf('workless_execution_duration_seconds_bucket{le="+Inf"} %d', $total);
        $lines[] = sprintf('workless_execution_duration_seconds_sum %.3F', ((int) ($row->total_ms ?? 0)) / 1000);
        $lines[] = sprintf('workless_execution_duration_seconds_count %d', $total);

        return $lines;
    }
}
