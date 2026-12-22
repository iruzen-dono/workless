<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AssistantMessage;
use App\Services\AssistantService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The Assistant section: the agent, with the workspace in front of it.
 *
 * The conversation is per workspace and per user, and it is stored: the agent
 * needs the previous turns, and a run of questions should survive a reload.
 */
class AssistantController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $messages = AssistantMessage::query()
            ->where('workspace_id', $workspace->id)
            ->where('user_id', $request->user()->id)
            ->latest('id')
            ->limit(50)
            ->get()
            ->reverse()
            ->values();

        return response()->json([
            'data' => $messages,
            'meta' => [
                'enabled' => app(AssistantService::class)->enabled($workspace),
                'count' => $messages->count(),
                // What the workspace has spent on questions, across every member:
                // the page can show a price instead of leaving a provider key as a
                // blank cheque. `measured` counts the answers whose transport
                // reported usage — an agent CLI reports none, and NULL is not zero.
                'usage' => [
                    'tokens_in' => (int) AssistantMessage::query()->where('workspace_id', $workspace->id)->sum('tokens_in'),
                    'tokens_out' => (int) AssistantMessage::query()->where('workspace_id', $workspace->id)->sum('tokens_out'),
                    'measured' => AssistantMessage::query()->where('workspace_id', $workspace->id)->whereNotNull('tokens_in')->count(),
                ],
            ],
        ]);
    }

    public function store(Request $request, AssistantService $assistant): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if (! $assistant->enabled($workspace)) {
            return response()->json([
                'message' => 'The Assistant is disabled on this instance. Set WORKLESS_ASSISTANT_ENABLED=true and '
                    .'WORKLESS_AGENT_ENABLED=true with an agent configured — or save a provider key for this '
                    .'workspace in the Assistant settings.',
            ], 503);
        }

        $validated = $request->validate([
            'content' => 'required|string|max:8000',
        ]);

        // Question, answer, and — when the answer asked for one — the executed
        // action, with its real outcome.
        $messages = $assistant->ask($workspace, $request->user(), $validated['content']);

        return response()->json([
            'data' => $messages,
        ], 201);
    }

    public function destroy(Request $request, AssistantService $assistant): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $deleted = $assistant->reset($workspace, $request->user());

        return response()->json(['message' => 'Conversation cleared.', 'deleted' => $deleted]);
    }
}
