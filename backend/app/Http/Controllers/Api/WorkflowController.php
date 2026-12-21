<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Step;
use App\Models\StepConnection;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Rules\ValidStepType;
use App\Services\ExecutionStarter;
use App\Services\WorkflowSnapshot;
use App\Support\StepBudget;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class WorkflowController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $query = Workflow::where('workspace_id', $workspace->id);

        // Filter by status
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        // Search by name
        if ($request->filled('search')) {
            $query->where('name', 'like', '%'.$request->search.'%');
        }

        $workflows = $query->latest()->paginate($this->perPage($request));

        return response()->json($workflows);
    }

    public function store(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validator = Validator::make($request->all(), [
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'status' => ['sometimes', 'string', 'in:draft,active,paused,archived'],
            'tags' => ['nullable', 'array'],
            'max_concurrent' => ['nullable', 'integer', 'min:1', 'max:100'],
            'failure_webhook_url' => ['nullable', 'url', 'max:2048'],
            'failure_webhook_format' => ['nullable', 'in:generic,slack,discord'],
            // The pair is the rule: a window without a count can never fire, so
            // the API refuses half of it instead of storing a setting that does
            // nothing.
            'failure_threshold_count' => ['nullable', 'required_with:failure_threshold_minutes', 'integer', 'min:2', 'max:100'],
            'failure_threshold_minutes' => ['nullable', 'required_with:failure_threshold_count', 'integer', 'min:1', 'max:1440'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        $workflow = Workflow::create([
            'workspace_id' => $workspace->id,
            'name' => $request->name,
            'description' => $request->description,
            'status' => $request->status ?? 'draft',
            'tags' => $request->tags,
            'max_concurrent' => $request->max_concurrent,
            'failure_webhook_url' => $request->failure_webhook_url,
            'failure_webhook_format' => $request->failure_webhook_format ?? 'generic',
        ]);

        return response()->json([
            'message' => 'Workflow created.',
            'data' => $workflow,
        ], 201);
    }

    public function show(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $workflow->load([
            'steps',
            'stepConnections',
            'versions' => fn ($q) => $q->latest()->limit(10),
        ]);

        $data = $workflow->toArray();
        $data['rev'] = $workflow->revision();

        return response()->json(['data' => $data]);
    }

    public function update(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'name' => ['sometimes', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'status' => ['sometimes', 'string', 'in:draft,active,paused,archived'],
            'tags' => ['nullable', 'array'],
            'max_concurrent' => ['nullable', 'integer', 'min:1', 'max:100'],
            'failure_webhook_url' => ['nullable', 'url', 'max:2048'],
            'failure_webhook_format' => ['nullable', 'in:generic,slack,discord'],
            // The pair is the rule: a window without a count can never fire, so
            // the API refuses half of it instead of storing a setting that does
            // nothing.
            'failure_threshold_count' => ['nullable', 'required_with:failure_threshold_minutes', 'integer', 'min:2', 'max:100'],
            'failure_threshold_minutes' => ['nullable', 'required_with:failure_threshold_count', 'integer', 'min:1', 'max:1440'],
            'rev' => ['sometimes', 'nullable', 'string', 'max:128'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        $expected = $request->input('rev');

        if ($expected !== null && $expected !== $workflow->revision()) {
            return response()->json([
                'message' => 'This workflow changed since you loaded it. Reload before saving.',
                'rev' => $workflow->revision(),
            ], 409);
        }

        $workflow->update($request->only([
            'name', 'description', 'status', 'tags', 'max_concurrent',
            'failure_webhook_url', 'failure_webhook_format',
            'failure_threshold_count', 'failure_threshold_minutes',
        ]));

        $fresh = $workflow->fresh();

        return response()->json([
            'message' => 'Workflow updated.',
            'data' => $fresh,
            'rev' => $fresh->revision(),
        ]);
    }

    public function destroy(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $workflow->update(['status' => 'archived']);

        return response()->json(['message' => 'Workflow archived.']);
    }

    public function deploy(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'definition' => ['sometimes', 'array'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        if ($workflow->steps()->count() === 0) {
            return response()->json(['message' => 'A workflow needs at least one step before it can be deployed.'], 422);
        }

        if ($request->definition === null) {
            // Deploying an unchanged graph again must not mint a duplicate
            // version; pin() reuses the snapshot when nothing moved.
            $version = app(WorkflowSnapshot::class)->pin($workflow);
        } else {
            $latestVersion = $workflow->versions()->latest('version_number')->first();
            $nextVersion = $latestVersion ? $latestVersion->version_number + 1 : 1;

            $version = WorkflowVersion::create([
                'workflow_id' => $workflow->id,
                'version_number' => $nextVersion,
                'definition' => $request->definition,
            ]);
        }

        // Set workflow to active
        $workflow->update(['status' => 'active']);

        return response()->json([
            'message' => 'Workflow deployed.',
            'data' => $version,
        ], 201);
    }

    public function execute(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        if ($workflow->steps()->count() === 0) {
            return response()->json(['message' => 'This workflow has no steps to run.'], 422);
        }

        // Manual executions are high priority.
        $priority = in_array($request->input('priority', 'high'), ['high', 'default', 'low'])
            ? $request->input('priority', 'high')
            : 'high';

        // The run's input is an array all the way down (the column is cast to
        // one), so a caller sending `{"input": "a sentence"}` used to reach
        // ExecutionStarter as a string and blow up as a 500. A scalar is the
        // payload itself: wrap it under `text`, the key the templates read,
        // and refuse a list rather than inventing a meaning for it.
        $rawInput = $request->input('input_data', $request->input('input', []));

        if (is_scalar($rawInput)) {
            $rawInput = ['text' => $rawInput];
        }

        // An empty body arrives as `[]`, which is a list by PHP's own rule but
        // means "no input at all" — only a non-empty list is ambiguous.
        if (! is_array($rawInput) || ($rawInput !== [] && array_is_list($rawInput))) {
            return response()->json([
                'message' => 'Validation failed.',
                'errors' => ['input' => ['The input must be a JSON object of fields to pass to the first step.']],
            ], 422);
        }

        $execution = app(ExecutionStarter::class)->start(
            $workflow,
            $rawInput,
            'manual',
            $priority,
        );

        return response()->json([
            'message' => 'Execution created.',
            'data' => $execution,
        ], 201);
    }

    public function clone(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        // Clone the workflow
        $clone = Workflow::create([
            'workspace_id' => $workspace->id,
            'name' => $workflow->name.' (copy)',
            'description' => $workflow->description,
            'status' => 'draft',
            'tags' => $workflow->tags,
        ]);

        // Clone all steps
        $stepIdMap = []; // old_id => new_id
        foreach ($workflow->steps as $step) {
            $newStep = Step::create([
                'workflow_id' => $clone->id,
                'step_type' => $step->step_type,
                'config' => $step->config,
                'position_x' => $step->position_x,
                'position_y' => $step->position_y,
                'label' => $step->label,
            ]);
            $stepIdMap[$step->id] = $newStep->id;
        }

        // Clone step connections
        foreach ($workflow->stepConnections as $connection) {
            $newSourceId = $stepIdMap[$connection->source_step_id] ?? null;
            $newTargetId = $stepIdMap[$connection->target_step_id] ?? null;
            if ($newSourceId && $newTargetId) {
                StepConnection::create([
                    'workflow_id' => $clone->id,
                    'source_step_id' => $newSourceId,
                    'target_step_id' => $newTargetId,
                    'label' => $connection->label,
                    'condition_expression' => $connection->condition_expression,
                ]);
            }
        }

        $clone->load(['steps', 'stepConnections']);

        return response()->json([
            'message' => 'Workflow duplicated.',
            'data' => $clone,
        ], 201);
    }

    public function export(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $workflow->load(['steps', 'stepConnections']);

        return response()->json([
            'data' => [
                'name' => $workflow->name,
                'description' => $workflow->description,
                'tags' => $workflow->tags,
                'steps' => $workflow->steps->map(fn ($s) => [
                    'step_type' => $s->step_type,
                    'config' => $s->config,
                    'position_x' => $s->position_x,
                    'position_y' => $s->position_y,
                    'label' => $s->label,
                ]),
                'connections' => $workflow->stepConnections->map(fn ($c) => [
                    'source_step_index' => $workflow->steps->search(fn ($s) => $s->id === $c->source_step_id),
                    'target_step_index' => $workflow->steps->search(fn ($s) => $s->id === $c->target_step_id),
                    'type' => $c->type,
                    'condition_expression' => $c->condition_expression,
                ]),
            ],
        ]);
    }

    /**
     * Depth-first walk over the imported indices. `$state`: 1 = on the current
     * path, 2 = finished. Meeting a node that is still on the path is the cycle.
     *
     * @param  array<int, list<int>>  $edges
     * @param  array<int, int>  $state
     */
    private function importHasCycle(array $edges, int $node, array &$state): bool
    {
        if (($state[$node] ?? 0) === 1) {
            return true;
        }

        if (($state[$node] ?? 0) === 2) {
            return false;
        }

        $state[$node] = 1;

        foreach ($edges[$node] ?? [] as $next) {
            if ($this->importHasCycle($edges, (int) $next, $state)) {
                return true;
            }
        }

        $state[$node] = 2;

        return false;
    }

    public function import(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validator = Validator::make($request->all(), [
            'name' => 'required|string|max:255',
            'description' => 'nullable|string',
            'tags' => 'nullable|array',
            'steps' => 'required|array|min:1',
            'steps.*.step_type' => ['required', 'string', new ValidStepType],
            'steps.*.config' => 'nullable|array',
            'steps.*.label' => 'nullable|string',
            'connections' => 'sometimes|array',
            'connections.*.source_step_index' => 'required|integer|min:0',
            'connections.*.target_step_index' => 'required|integer|min:0',
            'connections.*.type' => 'sometimes|string|in:success,error',
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        // A step that asks for more than a worker will ever give it would be
        // killed mid-run; refusing it here keeps the import all-or-nothing, and
        // names the step index so the author knows which one to fix.
        foreach ($request->steps as $i => $stepData) {
            $over = StepBudget::violation((string) $stepData['step_type'], (array) ($stepData['config'] ?? []));

            if ($over !== null) {
                return response()->json([
                    'message' => 'Validation failed.',
                    'errors' => ["steps.{$i}.config" => [$over]],
                ], 422);
            }
        }

        // A connection that points at a step index outside the list would be
        // silently dropped, leaving a half-imported graph: refuse it instead.
        foreach ($request->connections ?? [] as $conn) {
            if (! array_key_exists($conn['source_step_index'], $request->steps)
                || ! array_key_exists($conn['target_step_index'], $request->steps)) {
                return response()->json([
                    'message' => 'A connection points to a step index that does not exist.',
                ], 422);
            }
        }

        // The connection endpoints refuse a cycle; an import that skipped the
        // check would be a documented way around the rule — and a graph the
        // dispatcher re-queues until the run budget kills it.
        $edges = [];
        foreach ($request->connections ?? [] as $conn) {
            $edges[(int) $conn['source_step_index']][] = (int) $conn['target_step_index'];
        }

        $state = [];
        foreach (array_keys($edges) as $node) {
            if ($this->importHasCycle($edges, (int) $node, $state)) {
                return response()->json([
                    'message' => 'This import contains a cycle: the engine would re-queue the same steps for ever.',
                ], 422);
            }
        }

        $workflow = DB::transaction(function () use ($request, $workspace) {
            $workflow = Workflow::create([
                'workspace_id' => $workspace->id,
                'name' => $request->name,
                'description' => $request->description ?? '',
                'status' => 'draft',
                'tags' => $request->tags,
            ]);

            // Create steps and track mapping
            $stepIdMap = [];
            foreach ($request->steps as $i => $stepData) {
                $step = Step::create([
                    'workflow_id' => $workflow->id,
                    'step_type' => $stepData['step_type'],
                    'config' => $stepData['config'] ?? [],
                    'position_x' => $stepData['position_x'] ?? ($i * 50),
                    'position_y' => $stepData['position_y'] ?? ($i * 100),
                    'label' => $stepData['label'] ?? $stepData['step_type'],
                ]);
                $stepIdMap[$i] = $step->id;
            }

            // Create connections
            foreach ($request->connections ?? [] as $conn) {
                $sourceId = $stepIdMap[$conn['source_step_index']] ?? null;
                $targetId = $stepIdMap[$conn['target_step_index']] ?? null;
                if ($sourceId && $targetId) {
                    StepConnection::create([
                        'workflow_id' => $workflow->id,
                        'source_step_id' => $sourceId,
                        'target_step_id' => $targetId,
                        'type' => $conn['type'] ?? 'success',
                        'condition_expression' => $conn['condition_expression'] ?? null,
                    ]);
                }
            }

            return $workflow;
        });

        $workflow->load(['steps', 'stepConnections']);

        return response()->json([
            'message' => 'Workflow imported.',
            'data' => $workflow,
        ], 201);
    }
}
