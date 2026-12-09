<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Pagination\Paginator;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;

/**
 * The queue's failed jobs, read through the caller's workspace.
 *
 * `failed_jobs` is one table shared by every tenant, and its payload is the
 * only thing that says where a job came from: no workspace column, no foreign
 * key. The job this product fails is `DispatcherJob`, whose payload carries an
 * `executionId`; joining it to `executions` → `workflows` gives the workspace,
 * and a row that resolves to nothing belongs to nobody — it is hidden rather
 * than handed to all.
 */
class QueueMonitorController extends Controller
{
    /**
     * Rows of `failed_jobs` read at most, newest first.
     *
     * The page is a diagnostic, not an export: loading the whole table (payloads
     * and stack traces included) means the memory of the worker follows the size
     * of the backlog — the very thing someone opens this page to inspect. Beyond
     * this window the view is partial and says so (#157).
     */
    public const SCAN_LIMIT = 1000;

    public function stats(Request $request): JsonResponse
    {
        $queues = ['high', 'default', 'low'];
        $stats = [];

        foreach ($queues as $queue) {
            $pending = Redis::connection()->llen("queues:{$queue}");
            $delayed = Redis::connection()->zcount("queues:{$queue}:delayed", '-inf', '+inf') ?: 0;
            $reserved = Redis::connection()->zcount("queues:{$queue}:reserved", '-inf', '+inf') ?: 0;
            $total = $pending + $delayed + $reserved;

            $stats[$queue] = [
                'pending' => max(0, $pending),
                'delayed' => max(0, $delayed),
                'reserved' => max(0, $reserved),
                'total' => max(0, $total),
            ];
        }

        // Failed jobs count
        $failedCount = $this->failedJobsFor($this->workspaceId($request))->count();

        // Worker status (check if any php artisan queue:work is running)
        $workerCount = 0;
        if (PHP_OS_FAMILY === 'Windows') {
            exec('tasklist /FI "IMAGENAME eq php.exe" /FO CSV /NH 2>NUL', $output);
            $workerCount = count($output ?? []);
        } else {
            exec('ps aux | grep "artisan queue:work" | grep -v grep | wc -l', $output);
            $workerCount = (int) ($output[0] ?? 0);
        }

        return response()->json([
            'data' => [
                'queues' => $stats,
                'failed_jobs' => $failedCount,
                'failed_truncated' => $this->backlogExceedsWindow(),
                'active_workers' => max(0, $workerCount),
                'total_queued' => collect($stats)->sum('total'),
            ],
        ]);
    }

    public function failedJobs(Request $request): JsonResponse
    {
        $rows = $this->failedJobsFor($this->workspaceId($request))
            ->sortByDesc('failed_at')
            ->values();

        $perPage = $this->perPage($request);
        $page = (int) Paginator::resolveCurrentPage();

        $paginator = new LengthAwarePaginator(
            $rows->slice(($page - 1) * $perPage, $perPage)->values(),
            $rows->count(),
            $perPage,
            $page,
            ['path' => Paginator::resolveCurrentPath()]
        );

        // The window is bounded: say when it was hit, rather than letting a
        // partial list read as the whole backlog.
        $payload = $paginator->toArray();
        $payload['meta'] = ['truncated' => $this->backlogExceedsWindow()];

        return response()->json($payload);
    }

    /**
     * True when `failed_jobs` holds more rows than one request reads.
     */
    private function backlogExceedsWindow(): bool
    {
        return DB::table('failed_jobs')->count() > self::SCAN_LIMIT;
    }

    public function retry(string $id, Request $request): JsonResponse
    {
        $workspaceId = $this->workspaceId($request);

        if ($id === 'all') {
            // `queue:retry all` is instance-wide: explicit ids are what keeps it
            // inside this workspace, and an empty list stops here rather than
            // falling back to the command's idea of "all".
            $ids = $this->failedJobsFor($workspaceId)->pluck('uuid')->all();

            if ($ids === []) {
                return response()->json(['message' => 'No failed job to requeue.']);
            }

            Artisan::call('queue:retry', ['id' => $ids]);

            return response()->json(['message' => 'Failed jobs requeued.']);
        }

        $job = $this->failedJob($id, $workspaceId);

        if (! $job) {
            return response()->json(['message' => 'Failed job not found.'], 404);
        }

        Artisan::call('queue:retry', ['id' => [$job->uuid]]);

        return response()->json(['message' => 'Job requeued.']);
    }

    public function forget(string $id, Request $request): JsonResponse
    {
        $workspaceId = $this->workspaceId($request);

        if ($id === 'all') {
            $ids = $this->failedJobsFor($workspaceId)->pluck('uuid')->all();

            if ($ids !== []) {
                DB::table('failed_jobs')->whereIn('uuid', $ids)->delete();
            }

            return response()->json(['message' => 'Failed jobs removed.']);
        }

        $job = $this->failedJob($id, $workspaceId);

        if (! $job) {
            return response()->json(['message' => 'Failed job not found.'], 404);
        }

        DB::table('failed_jobs')->where('uuid', $job->uuid)->delete();

        return response()->json(['message' => 'Failed job removed.']);
    }

    private function workspaceId(Request $request): int
    {
        return (int) $request->attributes->get('workspace')->id;
    }

    /**
     * The failed rows this workspace owns. One owner query for the whole table,
     * whatever the number of rows: the payload parse is cheap, a lookup per row
     * would not be.
     *
     * @return Collection<int, object>
     */
    private function failedJobsFor(int $workspaceId): Collection
    {
        $rows = DB::table('failed_jobs')
            ->orderByDesc('failed_at')
            ->limit(self::SCAN_LIMIT)
            ->get();

        if ($rows->isEmpty()) {
            return $rows;
        }

        $owners = $this->ownersOf($rows);

        return $rows
            ->filter(fn (object $row) => ($owners[$row->uuid] ?? null) === $workspaceId)
            ->values();
    }

    private function failedJob(string $id, int $workspaceId): ?object
    {
        $row = ctype_digit($id)
            ? DB::table('failed_jobs')->find((int) $id)
            : DB::table('failed_jobs')->where('uuid', $id)->first();

        if (! $row) {
            return null;
        }

        $owners = $this->ownersOf(collect([$row]));

        return ($owners[$row->uuid] ?? null) === $workspaceId ? $row : null;
    }

    /**
     * `uuid => workspace id`, for the rows whose payload names an execution.
     *
     * @param  Collection<int, object>  $rows
     * @return array<string, int>
     */
    private function ownersOf(Collection $rows): array
    {
        $executionIds = [];

        foreach ($rows as $row) {
            $executionId = $this->executionIdOf((string) $row->payload);

            if ($executionId !== null) {
                $executionIds[$row->uuid] = $executionId;
            }
        }

        if ($executionIds === []) {
            return [];
        }

        $workspaces = DB::table('executions')
            ->join('workflows', 'workflows.id', '=', 'executions.workflow_id')
            ->whereIn('executions.id', array_values($executionIds))
            ->pluck('workflows.workspace_id', 'executions.id');

        $owners = [];

        foreach ($executionIds as $uuid => $executionId) {
            if (isset($workspaces[$executionId])) {
                $owners[$uuid] = (int) $workspaces[$executionId];
            }
        }

        return $owners;
    }

    /**
     * The execution a failed payload was carrying.
     *
     * Laravel keeps the job as a PHP-serialized string inside `data.command`,
     * so the id is read with a pattern rather than `unserialize()` on a value
     * that came from the queue.
     */
    private function executionIdOf(string $payload): ?int
    {
        $decoded = json_decode($payload, true);

        // The serialized command is a JSON string: once decoded its quotes are
        // no longer escaped, and the pattern is the plain one.
        $command = is_array($decoded) && is_string($decoded['data']['command'] ?? null)
            ? $decoded['data']['command']
            : $payload;

        if (! preg_match('/"executionId";i:(\d+)/', $command, $match)) {
            return null;
        }

        return (int) $match[1];
    }
}
