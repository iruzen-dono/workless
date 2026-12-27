<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        $user = User::where('email', $request->email)->first();

        if (! $user || ! Hash::check($request->password, $user->password)) {
            return response()->json(['message' => 'Invalid credentials.'], 401);
        }

        $token = $user->createToken('api-token')->plainTextToken;

        return response()->json([
            'message' => 'Login successful.',
            'data' => [
                'user' => $user,
                'token' => $token,
            ],
        ]);
    }

    public function register(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'string', 'confirmed', Password::defaults()],
            'workspace_name' => ['sometimes', 'string', 'max:255'],
        ]);

        // « The email has already been taken. » confirms an account exists for
        // that address — an enumeration oracle that the register throttle only
        // slows. The sentence stays neutral: it says the address could not be
        // used, not why.
        $validator->setCustomMessages([
            'email.unique' => "Ces informations ne permettent pas d'ouvrir un compte. Si vous avez déjà un compte, connectez-vous.",
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Validation failed.', 'errors' => $validator->errors()], 422);
        }

        $user = User::create([
            'name' => $request->name,
            'email' => $request->email,
            'password' => $request->password,
        ]);

        // Create default workspace
        $workspaceName = $request->workspace_name ?? "{$user->name}'s Workspace";
        $workspace = Workspace::create([
            'name' => $workspaceName,
            'slug' => str($workspaceName)->slug()->append('-'.str()->random(4)),
        ]);

        // Create default team in workspace
        $team = Team::create([
            'workspace_id' => $workspace->id,
            'name' => 'Owners',
        ]);

        // Add user as admin of the default team
        TeamMember::create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => 'admin',
        ]);

        $token = $user->createToken('api-token')->plainTextToken;

        return response()->json([
            'message' => 'Registration successful.',
            'data' => [
                'user' => $user,
                'token' => $token,
                'workspace' => $workspace,
            ],
        ], 201);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user();

        // /auth/* speaks about a person: an API key has no user to describe.
        if (! $user) {
            return response()->json(['message' => 'This endpoint requires a user session.'], 403);
        }

        $user->load('teamMembers.team.workspace');
        $workspace = $request->attributes->get('workspace');

        // The client needs to know what it may show: `role:admin` routes answer
        // 403, but a UI should not offer a button it is not allowed to press.
        $membership = $workspace
            ? $user->teamMembers->first(fn ($member) => $member->team?->workspace_id === $workspace->id)
            : null;

        return response()->json([
            'data' => [
                ...$user->toArray(),
                'role' => $membership?->role,
                'workspace' => $workspace?->only(['id', 'name', 'slug']),
            ],
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();

        if (! $user) {
            return response()->json(['message' => 'This endpoint requires a user session.'], 403);
        }

        $user->currentAccessToken()?->delete();

        return response()->json(['message' => 'Logged out successfully.']);
    }
}
