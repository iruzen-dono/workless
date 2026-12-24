<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Jobs\DispatcherJob;
use App\Models\ApprovalRequest;
use App\Models\Execution;
use App\Models\ExecutionStepResult;
use App\Models\Workflow;
use App\Services\ExecutionReplay;
use App\Support\SecretRedactor;
use Illuminate\Contracts\View\View;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ExecutionController extends Controller
{
    /**
     * The statuses a run no longer moves out of. Pinning only makes sense there:
     * a run still writing its own history is not a record yet.
     */
    private const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled', 'completed_with_errors'];

    /**
     * Every execution of the workspace, newest first.
     */
    public function all(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $query = Execution::query()
            ->whereHas('workflow', fn ($q) => $q->where('workspace_id', $workspace->id))
            ->with('workflow:id,name')
            ->latest();

        if ($request->filled('status')) {
            $query->where('status', $request->string('status'));
        }

        if ($request->filled('workflow_id')) {
            $query->where('workflow_id', $request->integer('workflow_id'));
        }

        return response()->json($query->paginate($this->perPage($request)));
    }

    public function index(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $executions = $workflow->executions()
            ->with('workflowVersion')
            ->latest()
            ->paginate($this->perPage($request));

        return response()->json($executions);
    }

    public function show(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        // Ensure the execution's workflow belongs to the user's workspace
        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        // `share_secret` is hidden from every payload, so the page cannot tell
        // from it whether a link is live. One boolean says it without handing out
        // the secret that would let anyone forge a new one.
        $snapshot = $this->snapshot($execution);
        $snapshot['share_active'] = $execution->share_secret !== null;

        return response()->json(['data' => $snapshot]);
    }

    /**
     * Live view of one execution, as server-sent events.
     *
     * The detail page used to render the one snapshot it fetched on load, so a
     * run in progress never moved. The stream pushes a frame each time the
     * status, a step result or a log line changes, then closes as soon as the
     * execution reaches a terminal status. No extra infrastructure: it reads
     * the same tables the API already serves.
     */
    public function stream(Request $request, Execution $execution): StreamedResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            abort(404, 'Not found.');
        }

        $maxSeconds = 120;

        return response()->stream(function () use ($execution, $maxSeconds) {
            $openedAt = microtime(true);
            $lastFrame = null;
            $lastBeat = microtime(true);

            // Back-off hint for any EventSource-style client.
            echo "retry: 2000\n\n";

            while (true) {
                $payload = $this->snapshot($execution->refresh());

                $fingerprint = hash('sha256', (string) json_encode([
                    $payload['status'],
                    array_map(
                        fn (array $result) => [$result['step_id'], $result['status'], $result['pass'] ?? 1],
                        $payload['step_results']
                    ),
                    count($payload['logs']),
                ]));

                if ($fingerprint !== $lastFrame) {
                    echo "event: snapshot\n";
                    echo 'data: '.json_encode(['data' => $payload])."\n\n";
                    $lastFrame = $fingerprint;
                    $lastBeat = microtime(true);
                } elseif (microtime(true) - $lastBeat > 10) {
                    // Keeps a proxy from closing an idle stream.
                    echo ": ping\n\n";
                    $lastBeat = microtime(true);
                }

                $this->flushStream();

                if (in_array($payload['status'], ['completed', 'failed', 'cancelled', 'completed_with_errors'], true)) {
                    break;
                }

                if (microtime(true) - $openedAt > $maxSeconds || connection_aborted()) {
                    break;
                }

                usleep(500_000);
            }

            echo "event: end\ndata: {}\n\n";
            $this->flushStream();
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache, no-transform',
            'X-Accel-Buffering' => 'no',
        ]);
    }

    /**
     * Run this execution again with the definition it used, not the current one.
     *
     * `retry` resumes the live graph from the failed step; `replay` proves the
     * old run again, byte for byte, even if the workflow was edited since.
     */
    public function replay(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        if (! in_array($execution->status, ['completed', 'completed_with_errors', 'failed', 'cancelled'], true)) {
            return response()->json([
                'message' => 'Only finished executions can be replayed.',
            ], 422);
        }

        try {
            $replayed = app(ExecutionReplay::class)->replay($execution);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json([
            'message' => 'Replay started.',
            'data' => $replayed,
            'replayed_from' => $execution->id,
        ], 201);
    }

    /**
     * Everything needed to prove what happened, in one file.
     *
     * The execution already cites the version it ran; this assembles that
     * definition, the inputs, every step result with its attempt count, and the
     * logs — the artefact you hand to someone who asks "show me what ran".
     * Nothing secret is included: integrations are never resolved here.
     */
    public function audit(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $snapshot = $this->snapshot($execution);

        $payload = [
            'schema' => 'workless.execution.audit/v1',
            'generated_at' => now()->toIso8601String(),
            'workspace' => [
                'id' => $workspace->id,
                'name' => $workspace->name,
            ],
            'workflow' => [
                'id' => $execution->workflow->id,
                'name' => $execution->workflow->name,
                'status' => $execution->workflow->status,
            ],
            'version' => $execution->workflowVersion ? [
                'id' => $execution->workflowVersion->id,
                'version_number' => $execution->workflowVersion->version_number,
                'definition' => SecretRedactor::definition($execution->workflowVersion->definition),
            ] : null,
            'execution' => array_diff_key($snapshot, array_flip([
                'workflow', 'workflow_version', 'step_results', 'logs',
            ])),
            'step_results' => $snapshot['step_results'],
            'logs' => $snapshot['logs'],
        ];

        return response()->json($payload, 200, [
            'Content-Disposition' => 'attachment; filename="workless-execution-'.$execution->id.'.audit.json"',
        ]);
    }

    /**
     * The same audit pack, as a document.
     *
     * The JSON is for machines; this is for the person who has to explain a run
     * to someone else. One file, no script, no external asset: open it, print it,
     * send it. Styled with the app's palette, and inverted for printing.
     */
    public function auditHtml(Request $request, Execution $execution): View
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            abort(404);
        }

        return view('audit.execution', $this->auditDocument($execution));
    }

    /**
     * Mint a link that opens the same document without an account.
     *
     * The secret is part of the URL, so the signature covers it: clearing the
     * column revokes every link ever minted for this run, with no share table and
     * no revocation list to keep in sync. A member of the workspace mints it; the
     * holder of the link only reads.
     */
    public function share(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $secret = $execution->share_secret ?: Str::random(40);

        if ($execution->share_secret !== $secret) {
            // Not fillable from the outside, and never serialised (see the model).
            $execution->forceFill(['share_secret' => $secret])->save();
        }

        $days = max(1, (int) config('workless.audit.share_days', 7));
        $expires = now()->addDays($days);

        return response()->json([
            'data' => [
                'url' => URL::temporarySignedRoute('audit.share', $expires, [
                    'execution' => $execution->id,
                    's' => $secret,
                ]),
                'expires_at' => $expires->toIso8601String(),
                'days' => $days,
            ],
        ]);
    }

    /** Revoke every link for this run. The old URLs answer 404, not "forbidden". */
    public function revokeShare(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $execution->forceFill(['share_secret' => null])->save();

        return response()->json(['message' => 'Share link revoked.']);
    }

    /**
     * The document, for someone who holds a valid signature.
     *
     * The `signed` middleware already refused a forged or expired URL. The secret
     * is checked again because it is what revocation clears: a link minted before
     * the revoke compares unequal and answers 404 — the same answer as an
     * execution that never existed, so a revoked link cannot be used to probe.
     */
    public function sharedAudit(Request $request, Execution $execution): View
    {
        $secret = (string) $request->query('s', '');

        if ($execution->share_secret === null
            || $secret === ''
            || ! hash_equals($execution->share_secret, $secret)) {
            abort(404);
        }

        return view('audit.execution', $this->auditDocument($execution));
    }

    /**
     * Everything the document needs, from one run.
     *
     * @return array<string, mixed>
     */
    private function auditDocument(Execution $execution): array
    {
        $snapshot = $this->snapshot($execution);
        $version = $execution->workflowVersion;

        $steps = collect($snapshot['step_results'] ?? [])
            ->sortBy('id')
            ->values()
            ->map(function (array $result): array {
                $started = $result['started_at'] ? Carbon::parse($result['started_at']) : null;
                $completed = $result['completed_at'] ? Carbon::parse($result['completed_at']) : null;

                return [
                    'label' => $result['step']['label'] ?? 'Étape #'.$result['step_id'],
                    'type' => $result['step']['step_type'] ?? null,
                    'status' => $result['status'] ?? 'pending',
                    'attempts' => $result['attempt_number'] ?? 1,
                    'duration' => $this->readableDuration($started, $completed),
                    'error' => $result['error_message'] ?? null,
                ];
            })
            ->all();

        $startedAt = $execution->started_at ? Carbon::parse($execution->started_at) : null;
        $completedAt = $execution->completed_at ? Carbon::parse($execution->completed_at) : null;

        return [
            'schema' => 'workless.execution.audit/v1',
            'generated_at' => now()->toIso8601String(),
            'workspace' => ['id' => $execution->workflow->workspace_id, 'name' => $execution->workflow->workspace->name],
            'workflow' => ['id' => $execution->workflow->id, 'name' => $execution->workflow->name],
            'version' => $version ? [
                'id' => $version->id,
                'version_number' => $version->version_number,
                'definition' => SecretRedactor::definition($version->definition),
            ] : null,
            'execution' => [
                'id' => $execution->id,
                'status' => $execution->status,
                'triggered_by' => $execution->triggered_by,
                'error_message' => $execution->error_message,
            ],
            'duration' => $this->readableDuration($startedAt, $completedAt),
            'started' => $startedAt?->toDateTimeString() ?? '—',
            'steps' => $steps,
            'logs' => array_slice($snapshot['logs'] ?? [], -50),
        ];
    }

    /** Milliseconds, said the way a person reads them. */
    private function readableDuration(?Carbon $from, ?Carbon $to): string
    {
        if (! $from || ! $to) {
            return '—';
        }

        $ms = (int) $from->diffInMilliseconds($to);

        if ($ms < 1000) {
            return $ms.' ms';
        }

        if ($ms < 60000) {
            return number_format($ms / 1000, 1).' s';
        }

        // Hours and days, like the web's formatDuration: a run that waited 72 h
        // on an approval gate used to read "4320 min 0 s".
        $totalSeconds = intdiv($ms, 1000);
        $days = intdiv($totalSeconds, 86400);
        $hours = intdiv($totalSeconds % 86400, 3600);
        $minutes = intdiv($totalSeconds % 3600, 60);
        $seconds = $totalSeconds % 60;

        if ($days > 0) {
            return $days.' j '.$hours.' h';
        }

        if ($hours > 0) {
            return $hours.' h '.$minutes.' min';
        }

        return $minutes.' min '.$seconds.' s';
    }

    /**
     * Put two runs of the same workflow side by side.
     *
     * The audit pack answers "what ran"; this answers "why did this one behave
     * differently" — the question you actually ask at 2am. Everything is keyed
     * on step id: status, attempts, duration, and whether the output payload
     * changed (canonical JSON, because Postgres reorders jsonb keys).
     *
     * `?with=` picks the run to compare against; by default it is the most
     * recent successful run of the same workflow.
     */
    public function compare(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $other = null;

        if ($request->filled('with')) {
            $other = Execution::with('workflow')->find($request->integer('with'));

            if (! $other || $other->workflow->workspace_id !== $workspace->id) {
                return response()->json(['message' => 'Not found.'], 404);
            }

            if ((int) $other->workflow_id !== (int) $execution->workflow_id) {
                return response()->json([
                    'message' => 'Both executions must belong to the same workflow.',
                ], 422);
            }
        } else {
            $other = Execution::where('workflow_id', $execution->workflow_id)
                ->where('id', '!=', $execution->id)
                ->whereIn('status', ['completed', 'completed_with_errors'])
                ->orderByDesc('started_at')
                ->first();

            if (! $other) {
                return response()->json([
                    'message' => 'No other successful execution of this workflow to compare with. Pass ?with=<id>.',
                ], 422);
            }
        }

        $left = $execution->loadMissing(['executionStepResults.step', 'workflowVersion']);
        $right = $other->loadMissing(['executionStepResults.step', 'workflowVersion']);

        $leftResults = $left->executionStepResults->keyBy('step_id');
        $rightResults = $right->executionStepResults->keyBy('step_id');

        $stepIds = $leftResults->keys()->merge($rightResults->keys())->unique()->sort()->values();

        $steps = [];
        $firstDivergence = null;

        foreach ($stepIds as $stepId) {
            $a = $leftResults->get($stepId);
            $b = $rightResults->get($stepId);
            $step = $a?->step ?? $b?->step;

            $sameInput = $this->canonical($a?->input_data) === $this->canonical($b?->input_data);
            $sameOutput = $this->canonical($a?->output_data) === $this->canonical($b?->output_data);

            $row = [
                'step_id' => (int) $stepId,
                'label' => $step?->label,
                'step_type' => $step?->step_type,
                'left' => $this->sideOf($a),
                'right' => $this->sideOf($b),
                'same_input' => $sameInput,
                'same_output' => $sameOutput,
                // The values only when they differ: "changed" without the two
                // payloads is a shrug. Sending them when they are identical would
                // double a comparison that already says "same".
                'input' => $sameInput ? null : $this->payloadPair($a?->input_data, $b?->input_data),
                'output' => $sameOutput ? null : $this->payloadPair($a?->output_data, $b?->output_data),
            ];

            $steps[] = $row;

            // The first place the two runs stopped agreeing. A step missing on
            // one side counts: the run never got there.
            if ($firstDivergence === null && ($row['left']['status'] ?? null) !== ($row['right']['status'] ?? null)) {
                $firstDivergence = [
                    'step_id' => $row['step_id'],
                    'label' => $row['label'],
                    'left_status' => $row['left']['status'],
                    'right_status' => $row['right']['status'],
                ];
            }
        }

        $summarise = fn (Execution $e): array => [
            'id' => $e->id,
            // The client links to the definition diff, which lives under the
            // workflow: without this it would have to fetch the run again.
            'workflow_id' => $e->workflow_id,
            'status' => $e->status,
            'triggered_by' => $e->triggered_by,
            'started_at' => $e->started_at,
            'completed_at' => $e->completed_at,
            'duration_ms' => $e->duration_ms,
            'error_message' => $e->error_message,
            'workflow_version_id' => $e->workflow_version_id,
            'version_number' => $e->workflowVersion?->version_number,
        ];

        return response()->json([
            'data' => [
                'left' => $summarise($left),
                'right' => $summarise($right),
                // False when the workflow was edited between the two runs: the
                // comparison is still useful, but not "the same input twice".
                'same_definition' => (int) $left->workflow_version_id === (int) $right->workflow_version_id,
                'first_divergence' => $firstDivergence,
                'steps' => $steps,
            ],
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function sideOf(?ExecutionStepResult $result): array
    {
        if ($result === null) {
            return ['status' => null, 'attempts' => null, 'duration_ms' => null, 'error_message' => null];
        }

        $duration = null;

        if ($result->started_at !== null && $result->completed_at !== null) {
            $duration = (int) round($result->started_at->diffInMilliseconds($result->completed_at));
        }

        return [
            'status' => $result->status,
            'attempts' => (int) $result->attempt_number,
            'duration_ms' => $duration,
            'error_message' => $result->error_message,
        ];
    }

    /**
     * Both sides of a payload that changed, as compact JSON.
     *
     * Capped: one runaway step output must not turn an incident page into a
     * download, and a truncated preview still answers "what kind of value was
     * it" — the full text lives in the step result anyway.
     *
     * @return array{left: array{json: string|null, truncated: bool}, right: array{json: string|null, truncated: bool}}
     */
    private function payloadPair(mixed $left, mixed $right, int $cap = 4000): array
    {
        return [
            'left' => $this->renderPayload($left, $cap),
            'right' => $this->renderPayload($right, $cap),
            'changes' => $this->fieldDiff($left, $right),
        ];
    }

    /**
     * The fields that moved, one line each.
     *
     * Two 40-key objects side by side are unreadable at 2am: the question is
     * "what changed", and the answer is a list of paths, not two blobs to eyeball.
     * Both payloads are flattened (dotted keys, `[i]` for list entries), matched
     * by path, and every value is reduced to one capped scalar — a nested object
     * that changed type shows as its JSON, not as a silent `changed`.
     *
     * @return array{items: list<array{path: string, kind: string, left: string|null, right: string|null}>, truncated: bool}
     */
    private function fieldDiff(mixed $left, mixed $right, int $limit = 50, int $valueCap = 120): array
    {
        $items = [];
        $this->diffNodes($left, $right, '', $items, $valueCap);

        return [
            'items' => array_slice($items, 0, $limit),
            'truncated' => count($items) > $limit,
        ];
    }

    /**
     * Walk both payloads together and report the leaves that moved.
     *
     * Two arrays of the same kind are descended (a map into `.key`, a list into
     * `[i]`); anything else — a scalar, or a container that changed shape — is
     * one change at its own path, with both values reduced to one capped scalar.
     * Equal subtrees are pruned, so a 40-key object with one field changed
     * reports one line.
     *
     * @param  list<array{path: string, kind: string, left: string|null, right: string|null}>  $items
     */
    private function diffNodes(mixed $left, mixed $right, string $path, array &$items, int $cap): void
    {
        if ($this->canonical($left) === $this->canonical($right)) {
            return;
        }

        $bothArrays = is_array($left) && is_array($right);
        $sameShape = $bothArrays && array_is_list($left) === array_is_list($right);

        if ($sameShape) {
            $isList = array_is_list($left);
            $keys = array_unique(array_merge(array_keys($left), array_keys($right)));
            sort($keys);

            foreach ($keys as $key) {
                $childPath = $isList
                    ? $path.'['.$key.']'
                    : ($path === '' ? (string) $key : $path.'.'.$key);

                $hasLeft = array_key_exists($key, $left);
                $hasRight = array_key_exists($key, $right);

                if ($hasLeft && $hasRight) {
                    $this->diffNodes($left[$key], $right[$key], $childPath, $items, $cap);
                } elseif ($hasLeft) {
                    $items[] = [
                        'path' => $childPath,
                        'kind' => 'removed',
                        'left' => $this->scalar($left[$key], $cap),
                        'right' => null,
                    ];
                } else {
                    $items[] = [
                        'path' => $childPath,
                        'kind' => 'added',
                        'left' => null,
                        'right' => $this->scalar($right[$key], $cap),
                    ];
                }
            }

            return;
        }

        $items[] = [
            'path' => $path === '' ? '(valeur)' : $path,
            'kind' => 'changed',
            'left' => $this->scalar($left, $cap),
            'right' => $this->scalar($right, $cap),
        ];
    }

    private function scalar(mixed $value, int $cap): string
    {
        $text = match (true) {
            $value === null => 'null',
            $value === true => 'true',
            $value === false => 'false',
            is_scalar($value) => (string) $value,
            default => json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?: '',
        };

        return strlen($text) <= $cap ? $text : substr($text, 0, $cap).'…';
    }

    /**
     * @return array{json: string|null, truncated: bool}
     */
    private function renderPayload(mixed $value, int $cap): array
    {
        if ($value === null) {
            return ['json' => null, 'truncated' => false];
        }

        $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?: '';

        if (strlen($json) <= $cap) {
            return ['json' => $json, 'truncated' => false];
        }

        return ['json' => substr($json, 0, $cap).'…', 'truncated' => true];
    }

    /**
     * jsonb does not keep key order, so two identical payloads can serialise
     * differently. Sort the keys before comparing, or every stored step looks
     * "changed".
     */
    private function canonical(mixed $value): string
    {
        if ($value === null) {
            return '';
        }

        $sort = function (mixed $node) use (&$sort): mixed {
            if (! is_array($node)) {
                return $node;
            }

            $isList = array_is_list($node);
            $out = [];

            foreach ($node as $key => $child) {
                $out[$key] = $sort($child);
            }

            if (! $isList) {
                ksort($out);
            }

            return $out;
        };

        return (string) json_encode($sort($value));
    }

    private function snapshot(Execution $execution): array
    {
        $execution->load([
            'workflow',
            'workflowVersion',
            'executionStepResults' => fn ($q) => $q->with('step')->orderBy('started_at'),
            'executionLogs' => fn ($q) => $q->with('step')->orderBy('created_at'),
        ]);

        // Stable, friendly keys for the UI (relations serialise as snake_case
        // of the method name, which leaked Eloquent internals into the client).
        $data = $execution->toArray();
        $data['step_results'] = SecretRedactor::stepRows($execution->executionStepResults->toArray());
        $data['logs'] = SecretRedactor::stepRows($execution->executionLogs->toArray());
        // The snapshot embeds the pinned definition too (workflow_version.definition)
        // — the same credentials, in another place.
        if (isset($data['workflow_version']) && is_array($data['workflow_version'])) {
            $data['workflow_version']['definition'] = SecretRedactor::definition($data['workflow_version']['definition'] ?? null);
        }
        unset($data['execution_step_results'], $data['execution_logs']);

        return $data;
    }

    private function flushStream(): void
    {
        if (ob_get_level() > 0) {
            ob_flush();
        }

        flush();
    }

    /**
     * Retry a finished execution. When a step failed, the new run resumes at
     * that step with the input it had, instead of replaying the whole workflow.
     */
    public function retry(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        if (! in_array($execution->status, ['completed', 'failed', 'completed_with_errors', 'cancelled'], true)) {
            return response()->json([
                'message' => 'Only finished executions can be retried.',
            ], 422);
        }

        $failed = $execution->executionStepResults()
            ->where('status', 'failed')
            ->orderByDesc('started_at')
            ->first();

        $input = $execution->input_data ?? [];

        if ($failed) {
            $input = $failed->input_data ?? [];
        }

        $input['_retry_of'] = $execution->id;

        $retry = Execution::create([
            'workflow_id' => $execution->workflow_id,
            'workflow_version_id' => $execution->workflow_version_id,
            // The cursor is dispatcher state, not an input: it lives in its own
            // column so the payload stays the payload.
            'resume_step_id' => $failed?->step_id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => $input,
        ]);

        DispatcherJob::dispatch($retry);

        return response()->json([
            'message' => $failed
                ? 'Retry queued from the failed step.'
                : 'Retry queued from the start.',
            'data' => $retry,
            'resumed_from_step_id' => $failed?->step_id,
        ], 201);
    }

    public function cancel(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        if (! in_array($execution->status, ['pending', 'running', 'paused'])) {
            return response()->json(['message' => 'Execution cannot be cancelled in its current state.'], 422);
        }

        $execution->update([
            'status' => 'cancelled',
            'completed_at' => now(),
        ]);

        // A paused run's request is a decision nobody can make any more. Left
        // `pending`, a later answer would resume a run the user cancelled.
        ApprovalRequest::where('execution_id', $execution->id)
            ->where('status', 'pending')
            ->update([
                'status' => 'cancelled',
                'responded_at' => now(),
            ]);

        return response()->json([
            'message' => 'Execution cancelled.',
            'data' => $execution->fresh(),
        ]);
    }

    /**
     * Keep this run past the retention window.
     *
     * Retention is scheduled, silent and irreversible: a run someone needed to
     * prove a month later is simply gone. Pinning is the member's answer to that,
     * and it is refused for a run that has not finished — there is nothing to
     * prove about a run still writing its own history.
     */
    public function pin(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'note' => ['nullable', 'string', 'max:255'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        if ($execution->pinned_at !== null) {
            return response()->json([
                'message' => 'This execution is already pinned.',
                'data' => $execution->fresh(),
            ]);
        }

        if (! in_array($execution->status, self::TERMINAL_STATUSES, true)) {
            return response()->json([
                'message' => 'Only a finished execution can be pinned: there is nothing to keep yet.',
            ], 422);
        }

        $execution->update([
            'pinned_at' => now(),
            'pin_note' => $request->input('note'),
        ]);

        return response()->json([
            'message' => 'Execution pinned: retention will not purge it.',
            'data' => $execution->fresh(),
        ]);
    }

    /**
     * Let retention take it again.
     */
    public function unpin(Request $request, Execution $execution): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $execution->update(['pinned_at' => null, 'pin_note' => null]);

        return response()->json([
            'message' => 'Execution unpinned: retention applies to it again.',
            'data' => $execution->fresh(),
        ]);
    }
}
