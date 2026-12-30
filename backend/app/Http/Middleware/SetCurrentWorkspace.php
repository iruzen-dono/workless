<?php

namespace App\Http\Middleware;

use App\Models\TeamMember;
use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SetCurrentWorkspace
{
    /**
     * Handle an incoming request.
     *
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        // An API key already resolved its workspace in AuthenticateApiKey;
        // a user token still derives it from the membership.
        if ($request->attributes->has('workspace')) {
            return $next($request);
        }

        $user = $request->user();

        if (! $user) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        // The workspace the user last chose (`POST /workspaces/{id}/switch`),
        // when that pointer still names a membership; the first membership
        // answers otherwise — the old behaviour, and the one a fresh account
        // (a single workspace) always takes.
        $teamMember = $this->membership($user, $user->current_workspace_id)
            ?? $this->membership($user);

        if (! $teamMember || ! $teamMember->team || ! $teamMember->team->workspace) {
            return response()->json(['message' => 'No workspace found for this user.'], 404);
        }

        $workspace = $teamMember->team->workspace;

        // Attach workspace to the request attributes
        $request->attributes->set('workspace', $workspace);

        return $next($request);
    }

    private function membership(User $user, ?int $workspaceId = null): ?TeamMember
    {
        $query = $user->teamMembers()->with('team.workspace');

        if ($workspaceId !== null) {
            $query->whereHas('team', fn ($query) => $query->where('workspace_id', $workspaceId));
        }

        return $query->first();
    }
}
