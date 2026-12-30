<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\TeamMember;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The spaces a user belongs to, and the one they last chose.
 *
 * `SetCurrentWorkspace` resolves the active workspace from
 * `users.current_workspace_id` when it still names a membership, then falls
 * back to the first membership. Switching merely writes that pointer.
 */
class WorkspaceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $current = $request->attributes->get('workspace');

        $rows = TeamMember::query()
            ->where('user_id', $request->user()->id)
            ->with('team.workspace')
            ->get()
            ->filter(fn (TeamMember $member) => $member->team?->workspace !== null)
            ->map(fn (TeamMember $member) => [
                'id' => $member->team->workspace->id,
                'name' => $member->team->workspace->name,
                'slug' => $member->team->workspace->slug,
                'role' => $member->role,
                'current' => $member->team->workspace->id === $current?->id,
            ])
            ->unique('id')
            ->values();

        return response()->json(['data' => $rows]);
    }

    public function switch(Request $request, Workspace $workspace): JsonResponse
    {
        $user = $request->user();

        $isMember = TeamMember::query()
            ->where('user_id', $user->id)
            ->whereHas('team', fn ($query) => $query->where('workspace_id', $workspace->id))
            ->exists();

        if (! $isMember) {
            abort(404);
        }

        $user->forceFill(['current_workspace_id' => $workspace->id])->save();

        return response()->json([
            'message' => 'Workspace switched.',
            'data' => $workspace->only(['id', 'name', 'slug']),
        ]);
    }
}
