<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AssistantMessage;
use App\Services\AssistantService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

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

    /**
     * The same question, answered as server-sent events.
     *
     * What the browser gets is the same stored exchange as the plain POST — the
     * question, the answer, the action if any. What changes is that a provider's
     * chunks reach it while they are produced (`delta` events) instead of after
     * the whole answer is written: a 25 s reply stops being a frozen screen.
     *
     * An agent transport cannot stream — it answers once, at the end — so the
     * `done` event carries the exchange either way, and the client renders the
     * deltas only when they come.
     */
    public function stream(Request $request, AssistantService $assistant): StreamedResponse|JsonResponse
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

        $user = $request->user();
        $content = $validated['content'];

        return response()->stream(function () use ($assistant, $workspace, $user, $content): void {
            // A browser that closes the tab mid-answer must not turn the run into
            // a lost exchange: the provider is already being paid for it.
            ignore_user_abort(true);

            $send = static function (string $event, array $data): void {
                echo "event: {$event}\n";
                echo 'data: '.json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n\n";

                if (ob_get_level() > 0) {
                    @ob_flush();
                }

                @flush();
            };

            echo "retry: 2000\n\n";

            try {
                $messages = $assistant->ask($workspace, $user, $content, function (string $delta) use ($send): void {
                    $send('delta', ['text' => $delta]);
                });
            } catch (\Throwable $e) {
                $send('error', ['message' => 'The Assistant failed: '.$e->getMessage()]);

                return;
            }

            $send('done', ['data' => $messages]);
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache',
            // The same instruction the execution stream relies on, repeated here
            // so a proxy in front of the app does not buffer the deltas.
            'X-Accel-Buffering' => 'no',
        ]);
    }

    public function destroy(Request $request, AssistantService $assistant): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $deleted = $assistant->reset($workspace, $request->user());

        return response()->json(['message' => 'Conversation cleared.', 'deleted' => $deleted]);
    }
}
