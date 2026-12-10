<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ApiKey;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Per-workspace keys for external callers.
 *
 * The plaintext is returned exactly once, at creation; the database only ever
 * sees its SHA-256. Listing a key never returns it, and revoking is a hard
 * delete — a key that no longer exists cannot be talked back into service.
 */
class ApiKeyController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $keys = ApiKey::query()
            ->where('workspace_id', $workspace->id)
            ->orderByDesc('created_at')
            ->paginate($this->perPage($request));

        // `quota` is the effective number (column or instance default); it is not
        // a column, so it is attached to each item instead of the model.
        return response()->json($keys->through(fn (ApiKey $key) => $key->append('quota')));
    }

    public function store(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'expires_at' => ['nullable', 'date', 'after:now'],
            // Requests per minute for this key. Null: the instance default.
            'rate_limit' => ['nullable', 'integer', 'min:1', 'max:10000'],
        ]);

        $plaintext = ApiKey::generateToken();

        $key = ApiKey::create([
            'workspace_id' => $workspace->id,
            'name' => $validated['name'],
            'key_hash' => ApiKey::hashToken($plaintext),
            'expires_at' => $validated['expires_at'] ?? null,
            'rate_limit' => $validated['rate_limit'] ?? null,
        ]);

        return response()->json([
            'message' => 'API key created.',
            'data' => [
                'id' => $key->id,
                'name' => $key->name,
                // Only chance to read it: nothing stored can produce it again.
                'key' => $plaintext,
                'expires_at' => $key->expires_at,
                'rate_limit' => $key->rate_limit,
                'quota' => $key->quota(),
                'created_at' => $key->created_at,
            ],
        ], 201);
    }

    public function destroy(Request $request, ApiKey $key): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        // Another workspace's key is not "forbidden": it does not exist here.
        if ($key->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $key->delete();

        return response()->json(['message' => 'API key revoked.']);
    }
}
