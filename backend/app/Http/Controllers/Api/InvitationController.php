<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Invitation;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;

/**
 * Invitations: an admin hands out a link for an address that has no account
 * yet (an existing account is added directly through POST /members). The token
 * is the capability — only its SHA-256 is stored, it lives seven days, and
 * accepting it makes the invitation's workspace the member's current one.
 */
class InvitationController extends Controller
{
    private const TTL_DAYS = 7;

    public function index(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $invitations = Invitation::query()
            ->where('workspace_id', $workspace->id)
            ->whereNull('accepted_at')
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (Invitation $invitation) => $this->row($invitation));

        return response()->json(['data' => $invitations]);
    }

    public function store(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validated = $request->validate([
            'email' => ['required', 'email'],
            'role' => ['required', 'in:admin,member'],
        ]);

        $email = strtolower($validated['email']);

        $user = User::where('email', $email)->first();

        if ($user && TeamMember::query()
            ->where('user_id', $user->id)
            ->whereHas('team', fn ($query) => $query->where('workspace_id', $workspace->id))
            ->exists()) {
            return response()->json(['message' => 'Already a member of this workspace.'], 409);
        }

        $pending = Invitation::query()
            ->where('workspace_id', $workspace->id)
            ->where('email', $email)
            ->whereNull('accepted_at')
            ->where('expires_at', '>', now())
            ->exists();

        if ($pending) {
            return response()->json(['message' => 'An invitation is already pending for this address.'], 409);
        }

        $token = Str::random(48);

        $invitation = Invitation::create([
            'workspace_id' => $workspace->id,
            'email' => $email,
            'role' => $validated['role'],
            'token_hash' => hash('sha256', $token),
            'expires_at' => now()->addDays(self::TTL_DAYS),
            'invited_by' => $request->user()->id,
        ]);

        return response()->json([
            'message' => 'Invitation created.',
            'data' => [
                ...$this->row($invitation),
                'url' => rtrim((string) config('workless.frontend_url'), '/').'/invite/'.$token,
            ],
        ], 201);
    }

    public function destroy(Request $request, Invitation $invitation): Response
    {
        $workspace = $request->attributes->get('workspace');

        abort_unless($invitation->workspace_id === $workspace->id, 404);

        $invitation->delete();

        return response()->noContent();
    }

    /** Public: the token in the URL is the capability, so no session is needed. */
    public function show(string $token): JsonResponse
    {
        $invitation = $this->find($token);

        if (! $invitation) {
            abort(404);
        }

        return response()->json([
            'data' => [
                'email' => $invitation->email,
                'role' => $invitation->role,
                'workspace' => ['name' => $invitation->workspace?->name],
                'expires_at' => $invitation->expires_at->toIso8601String(),
                'accepted' => $invitation->accepted_at !== null,
                'valid' => $invitation->accepted_at === null && $invitation->expires_at->isFuture(),
            ],
        ]);
    }

    public function accept(Request $request, string $token): JsonResponse
    {
        $invitation = $this->find($token);

        if (! $invitation) {
            abort(404);
        }

        if ($invitation->accepted_at !== null) {
            return response()->json(['message' => 'This invitation was already accepted.'], 409);
        }

        if ($invitation->expires_at->isPast()) {
            return response()->json(['message' => 'This invitation has expired.'], 422);
        }

        $user = $request->user();

        if (strtolower($user->email) !== $invitation->email) {
            return response()->json(['message' => 'This invitation is for another address.'], 403);
        }

        $already = TeamMember::query()
            ->where('user_id', $user->id)
            ->whereHas('team', fn ($query) => $query->where('workspace_id', $invitation->workspace_id))
            ->exists();

        if ($already) {
            return response()->json(['message' => 'Already a member of this workspace.'], 409);
        }

        $team = $invitation->workspace->teams()->first()
            ?? Team::create(['workspace_id' => $invitation->workspace_id, 'name' => 'Owners']);

        TeamMember::create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => $invitation->role,
        ]);

        $invitation->update(['accepted_at' => now()]);
        $user->forceFill(['current_workspace_id' => $invitation->workspace_id])->save();

        return response()->json([
            'message' => 'Invitation accepted.',
            'data' => $invitation->workspace->only(['id', 'name', 'slug']),
        ]);
    }

    private function find(string $token): ?Invitation
    {
        return Invitation::where('token_hash', hash('sha256', $token))->first();
    }

    /**
     * @return array{id: int, email: string, role: string, expires_at: string, created_at: string|null}
     */
    private function row(Invitation $invitation): array
    {
        return [
            'id' => $invitation->id,
            'email' => $invitation->email,
            'role' => $invitation->role,
            'expires_at' => $invitation->expires_at->toIso8601String(),
            'expired' => $invitation->expires_at->isPast(),
            'created_at' => $invitation->created_at?->toIso8601String(),
        ];
    }
}
