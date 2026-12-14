<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Step;
use App\Models\WebhookTrigger;
use App\Models\Workflow;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class WebhookTriggerController extends Controller
{
    public function index(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $triggers = $workflow->webhookTriggers()->with('step')->get();

        return response()->json(['data' => $triggers]);
    }

    public function store(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validated = $request->validate([
            'step_id' => 'nullable|exists:steps,id',
        ]);

        // `exists:steps,id` is instance-wide: without this check a member could
        // attach a trigger to a step of a workflow they do not own, and the run
        // would start on an id that is not in this graph.
        if (($validated['step_id'] ?? null) !== null
            && ! $workflow->steps()->whereKey($validated['step_id'])->exists()) {
            return response()->json(['message' => 'This step does not belong to this workflow.'], 422);
        }

        // Check if a webhook already exists for this workflow/step
        $existing = $workflow->webhookTriggers()
            ->where('step_id', $validated['step_id'] ?? null)
            ->first();

        if ($existing) {
            return response()->json([
                'message' => 'Webhook already exists.',
                'data' => $existing,
            ]);
        }

        $trigger = WebhookTrigger::create([
            'workflow_id' => $workflow->id,
            'step_id' => $validated['step_id'] ?? null,
            'token' => Str::random(32),
            // A token in the URL is already unguessable, so a fresh endpoint is
            // usable immediately: paste the URL, POST, done. A signing secret is
            // opt-in through update() — requiring one before anyone has a URL to
            // curl only produced 401s.
            'secret' => null,
            'is_active' => true,
        ]);

        return response()->json([
            'message' => 'Webhook created. POST to the URL to start a run.',
            'data' => $trigger,
        ], 201);
    }

    /**
     * Protect an existing endpoint with an HMAC secret, or remove it.
     *
     * The secret is returned exactly once, at the moment it is set: the column is
     * hidden and encrypted, so losing it means generating another one.
     */
    public function update(Request $request, WebhookTrigger $webhookTrigger): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($webhookTrigger->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $validated = $request->validate([
            'secret' => 'present|nullable|string|min:16|max:128',
        ]);

        $secret = $validated['secret'];

        $webhookTrigger->update(['secret' => $secret]);

        return response()->json([
            'message' => $secret === null
                ? 'Signature removed: the URL alone starts a run.'
                : 'Signature required from now on. Copy the secret, it is not shown again.',
            'data' => $secret === null
                ? $webhookTrigger->fresh()
                : $webhookTrigger->fresh()->makeVisible('secret'),
        ]);
    }

    public function regenerate(Request $request, WebhookTrigger $webhookTrigger): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($webhookTrigger->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $webhookTrigger->update([
            'token' => Str::random(32),
            'secret' => Str::random(48),
        ]);

        return response()->json([
            'message' => 'Webhook token and signing secret regenerated.',
            'data' => $webhookTrigger->fresh()->makeVisible('secret'),
        ]);
    }

    public function toggle(Request $request, WebhookTrigger $webhookTrigger): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($webhookTrigger->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $webhookTrigger->update(['is_active' => ! $webhookTrigger->is_active]);

        return response()->json([
            'message' => $webhookTrigger->is_active ? 'Webhook activated.' : 'Webhook deactivated.',
            'data' => $webhookTrigger->fresh(),
        ]);
    }

    public function destroy(Request $request, WebhookTrigger $webhookTrigger): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($webhookTrigger->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $webhookTrigger->delete();

        return response()->json(['message' => 'Webhook deleted.']);
    }
}
