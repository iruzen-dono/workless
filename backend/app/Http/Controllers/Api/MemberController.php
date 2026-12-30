<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Who belongs to the active workspace, and with which role.
 *
 * `team_members.role` is `admin` or `member`. Admins invite by e-mail and the
 * account has to exist already — an invitation to an unknown address would be
 * a promise the API cannot keep. A workspace always keeps at least one admin:
 * the last one cannot be demoted or removed.
 */
class MemberController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $members = TeamMember::query()
            ->whereHas('team', fn ($query) => $query->where('workspace_id', $workspace->id))
            ->with('user:id,name,email')
            ->orderBy('created_at')
            ->get()
            ->map(fn (TeamMember $member) => $this->row($member));

        return response()->json(['data' => $members]);
    }

    public function store(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validated = $request->validate([
            'email' => ['required', 'email'],
            'role' => ['required', 'in:admin,member'],
        ]);

        $user = User::where('email', $validated['email'])->first();

        if (! $user) {
            return response()->json([
                'message' => 'No account uses this address — the person must sign up first.',
                'errors' => ['email' => ['No account uses this address.']],
            ], 422);
        }

        $alreadyMember = TeamMember::query()
            ->where('user_id', $user->id)
            ->whereHas('team', fn ($query) => $query->where('workspace_id', $workspace->id))
            ->exists();

        if ($alreadyMember) {
            return response()->json(['message' => 'Already a member of this workspace.'], 409);
        }

        $team = $workspace->teams()->first()
            ?? Team::create(['workspace_id' => $workspace->id, 'name' => 'Owners']);

        $member = TeamMember::create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => $validated['role'],
        ]);

        $member->load('user:id,name,email');

        return response()->json(['message' => 'Member added.', 'data' => $this->row($member)], 201);
    }

    public function update(Request $request, TeamMember $member): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');
        $this->ensureInWorkspace($member, $workspace->id);

        $validated = $request->validate([
            'role' => ['required', 'in:admin,member'],
        ]);

        if ($member->role === 'admin' && $validated['role'] === 'member' && $this->adminCount($workspace->id) <= 1) {
            return response()->json(['message' => 'The workspace must keep at least one admin.'], 422);
        }

        $member->update(['role' => $validated['role']]);
        $member->load('user:id,name,email');

        return response()->json(['message' => 'Role updated.', 'data' => $this->row($member)]);
    }

    public function destroy(Request $request, TeamMember $member): Response|JsonResponse
    {
        $workspace = $request->attributes->get('workspace');
        $this->ensureInWorkspace($member, $workspace->id);

        if ($member->role === 'admin' && $this->adminCount($workspace->id) <= 1) {
            return response()->json(['message' => 'The workspace must keep at least one admin.'], 422);
        }

        $member->delete();

        // Leaving one's own workspace: drop the pointer so the next request
        // falls back to another membership (or 404 when there is none).
        if ($request->user()->current_workspace_id === $workspace->id) {
            $request->user()->forceFill(['current_workspace_id' => null])->save();
        }

        return response()->noContent();
    }

    /**
     * @return array{id: int, user_id: int, name: string|null, email: string|null, role: string, joined_at: string|null}
     */
    private function row(TeamMember $member): array
    {
        return [
            'id' => $member->id,
            'user_id' => $member->user_id,
            'name' => $member->user?->name,
            'email' => $member->user?->email,
            'role' => $member->role,
            'joined_at' => $member->created_at?->toIso8601String(),
        ];
    }

    private function ensureInWorkspace(TeamMember $member, int $workspaceId): void
    {
        $inWorkspace = $member->team()->where('workspace_id', $workspaceId)->exists();

        abort_unless($inWorkspace, 404);
    }

    private function adminCount(int $workspaceId): int
    {
        return TeamMember::query()
            ->where('role', 'admin')
            ->whereHas('team', fn ($query) => $query->where('workspace_id', $workspaceId))
            ->count();
    }
}
