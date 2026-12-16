<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ApiKey;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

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
            'rate_bucket' => (string) Str::uuid(),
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

    /**
     * Replace a key without changing what it is allowed to do.
     *
     * Rotation exists because the alternative is worse: revoke, then create,
     * leaves a window where the caller has no key at all, and people keep a
     * compromised key alive rather than accept that window. The new key carries
     * the same name, ceiling and expiry; the old one is deleted in the same
     * transaction, so there is never a moment with two live secrets.
     */
    public function rotate(Request $request, ApiKey $key): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($key->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        // Rotating a key that is already dead would mint a live key from an
        // expired contract: the caller decides, they do not inherit.
        if (! $key->isUsable()) {
            return response()->json([
                'message' => 'This key is expired or revoked; create a new one instead of rotating it.',
            ], 422);
        }

        $plaintext = ApiKey::generateToken();

        $rotated = DB::transaction(function () use ($key, $workspace, $plaintext) {
            $fresh = ApiKey::query()->create([
                'workspace_id' => $workspace->id,
                'name' => $key->name,
                'key_hash' => ApiKey::hashToken($plaintext),
                'expires_at' => $key->expires_at,
                'rate_limit' => $key->rate_limit,
                // Same bucket: the ceiling bounds the caller, not the secret.
                'rate_bucket' => $key->rate_bucket ?: (string) $key->id,
            ]);

            // Same transaction: two live secrets must never overlap.
            $key->delete();

            return $fresh;
        });

        return response()->json([
            'message' => 'API key rotated. The previous key stops working now.',
            'data' => [
                'id' => $rotated->id,
                'name' => $rotated->name,
                'key' => $plaintext,
                'expires_at' => $rotated->expires_at,
                'rate_limit' => $rotated->rate_limit,
                'quota' => $rotated->quota(),
                'created_at' => $rotated->created_at,
                'rotated_from' => $key->id,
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
