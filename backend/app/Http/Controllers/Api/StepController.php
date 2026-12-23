<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Step;
use App\Models\Workflow;
use App\Rules\ValidStepType;
use App\Services\ScheduleSync;
use App\Support\StepBudget;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class StepController extends Controller
{
    public function index(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $steps = $workflow->steps()->orderBy('position_y')->orderBy('position_x')->get();

        return response()->json(['data' => $steps]);
    }

    public function show(Request $request, Workflow $workflow, Step $step): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        // `apiResource` registers the route; without this method the endpoint
        // answered 500 for every caller, its own workspace included.
        if ($workflow->workspace_id !== $workspace->id || $step->workflow_id !== $workflow->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        return response()->json(['data' => $step]);
    }

    public function store(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'step_type' => ['required', 'string', 'max:255', new ValidStepType],
            'config' => ['nullable', 'array'],
            'position_x' => ['nullable', 'numeric'],
            'position_y' => ['nullable', 'numeric'],
            'label' => ['nullable', 'string', 'max:255'],
            'rev' => ['sometimes', 'nullable', 'string', 'max:128'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        if ($over = StepBudget::violation((string) $request->step_type, (array) ($request->config ?? []))) {
            return response()->json(['message' => 'Validation failed.', 'errors' => ['config' => [$over]]], 422);
        }

        if ($this->staleRevision($request, $workflow)) {
            return $this->conflict($workflow);
        }

        $step = Step::create([
            'workflow_id' => $workflow->id,
            'step_type' => $request->step_type,
            'config' => $request->config ?? [],
            'position_x' => $request->position_x ?? 0,
            'position_y' => $request->position_y ?? 0,
            'label' => $request->label,
        ]);

        ScheduleSync::forWorkflow($workflow);

        return response()->json([
            'message' => 'Step created.',
            'data' => $step,
            'rev' => $workflow->revision(),
        ], 201);
    }

    public function update(Request $request, Workflow $workflow, Step $step): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id || $step->workflow_id !== $workflow->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'step_type' => ['sometimes', 'string', 'max:255', new ValidStepType],
            'config' => ['nullable', 'array'],
            'position_x' => ['nullable', 'numeric'],
            'position_y' => ['nullable', 'numeric'],
            'label' => ['nullable', 'string', 'max:255'],
            'rev' => ['sometimes', 'nullable', 'string', 'max:128'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        if ($this->staleRevision($request, $workflow)) {
            return $this->conflict($workflow);
        }

        // The effective values: a request may change the type, the config, both,
        // or neither — checking only what was sent would let a PATCH swap in a
        // 900 s delay by changing the type alone.
        $effectiveType = (string) ($request->step_type ?? $step->step_type);
        $effectiveConfig = $request->has('config') ? (array) $request->config : (array) $step->config;

        if ($over = StepBudget::violation($effectiveType, $effectiveConfig)) {
            return response()->json(['message' => 'Validation failed.', 'errors' => ['config' => [$over]]], 422);
        }

        $step->update($request->only([
            'step_type', 'config', 'position_x', 'position_y', 'label',
        ]));

        ScheduleSync::forWorkflow($workflow);

        return response()->json([
            'message' => 'Step updated.',
            'data' => $step->fresh(),
            'rev' => $workflow->revision(),
        ]);
    }

    public function destroy(Request $request, Workflow $workflow, Step $step): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id || $step->workflow_id !== $workflow->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        if ($this->staleRevision($request, $workflow)) {
            return $this->conflict($workflow);
        }

        $step->delete();

        ScheduleSync::forWorkflow($workflow);

        return response()->json([
            'message' => 'Step deleted.',
            'rev' => $workflow->revision(),
        ]);
    }

    private function staleRevision(Request $request, Workflow $workflow): bool
    {
        $expected = $request->input('rev');

        return $expected !== null && $expected !== $workflow->revision();
    }

    private function conflict(Workflow $workflow): JsonResponse
    {
        return response()->json([
            'message' => 'This workflow changed since you loaded it. Reload before saving.',
            'rev' => $workflow->revision(),
        ], 409);
    }
}
