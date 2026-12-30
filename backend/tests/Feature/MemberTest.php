<?php

namespace Tests\Feature;

use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Who is in a workspace, and the pointer that says which workspace a user is
 * in (`users.current_workspace_id`). The membership is the gate: a stranger
 * never learns a workspace exists — switching to one answers 404, not 403.
 */
class MemberTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private Workspace $workspace;

    private Team $team;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::factory()->create(['name' => 'Ada Admin', 'email' => 'ada@example.test']);
        $this->workspace = Workspace::factory()->create(['name' => 'Acme']);
        $this->team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $this->team->id,
            'user_id' => $this->admin->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($this->admin);
    }

    private function workspaceOf(User $user, string $name = 'Elsewhere'): Workspace
    {
        $workspace = Workspace::factory()->create(['name' => $name]);
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => 'admin',
        ]);

        return $workspace;
    }

    public function test_the_member_list_shows_everyone_in_the_workspace(): void
    {
        $bob = User::factory()->create(['name' => 'Bob', 'email' => 'bob@example.test']);
        TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);

        // A member of another workspace must not appear in this list.
        $other = User::factory()->create(['email' => 'other@example.test']);
        $this->workspaceOf($other);

        $response = $this->getJson('/api/members')->assertOk();

        $emails = collect($response->json('data'))->pluck('email')->sort()->values()->all();
        $this->assertSame(['ada@example.test', 'bob@example.test'], $emails);
        $this->assertSame('member', collect($response->json('data'))->firstWhere('email', 'bob@example.test')['role']);
    }

    public function test_an_admin_adds_an_existing_account_by_email(): void
    {
        $bob = User::factory()->create(['name' => 'Bob', 'email' => 'bob@example.test']);

        $this->postJson('/api/members', ['email' => 'bob@example.test', 'role' => 'member'])
            ->assertStatus(201)
            ->assertJsonPath('data.email', 'bob@example.test')
            ->assertJsonPath('data.role', 'member');

        $this->assertDatabaseHas('team_members', [
            'team_id' => $this->team->id,
            'user_id' => $bob->id,
            'role' => 'member',
        ]);
    }

    public function test_an_unknown_address_is_refused(): void
    {
        $this->postJson('/api/members', ['email' => 'ghost@example.test', 'role' => 'member'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');

        $this->assertDatabaseCount('team_members', 1);
    }

    public function test_adding_an_existing_member_is_a_conflict(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);

        $this->postJson('/api/members', ['email' => 'bob@example.test', 'role' => 'admin'])
            ->assertStatus(409);
    }

    public function test_a_member_cannot_invite(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        $member = TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);
        User::factory()->create(['email' => 'carol@example.test']);

        Sanctum::actingAs($bob);

        $this->postJson('/api/members', ['email' => 'carol@example.test', 'role' => 'member'])->assertStatus(403);
        $this->patchJson("/api/members/{$member->id}", ['role' => 'admin'])->assertStatus(403);
        $this->deleteJson("/api/members/{$member->id}")->assertStatus(403);
    }

    public function test_an_admin_promotes_a_member(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        $member = TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);

        $this->patchJson("/api/members/{$member->id}", ['role' => 'admin'])
            ->assertOk()
            ->assertJsonPath('data.role', 'admin');

        $this->assertSame('admin', $member->fresh()->role);
    }

    public function test_the_last_admin_cannot_be_demoted(): void
    {
        $member = TeamMember::where('user_id', $this->admin->id)->firstOrFail();

        $this->patchJson("/api/members/{$member->id}", ['role' => 'member'])->assertStatus(422);
        $this->assertSame('admin', $member->fresh()->role);
    }

    public function test_the_last_admin_cannot_be_removed(): void
    {
        $member = TeamMember::where('user_id', $this->admin->id)->firstOrFail();

        $this->deleteJson("/api/members/{$member->id}")->assertStatus(422);
        $this->assertDatabaseHas('team_members', ['id' => $member->id]);
    }

    public function test_removing_a_member_ends_their_access(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        $member = TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);

        $this->deleteJson("/api/members/{$member->id}")->assertNoContent();

        // Bob has no membership left: the workspace cannot resolve for him.
        Sanctum::actingAs($bob);
        $this->getJson('/api/workflows')->assertStatus(404);
    }

    public function test_a_member_of_another_workspace_is_a_404(): void
    {
        $stranger = User::factory()->create(['email' => 'stranger@example.test']);
        $otherWorkspace = $this->workspaceOf($stranger);
        $strangerMember = TeamMember::where('user_id', $stranger->id)->firstOrFail();

        $this->patchJson("/api/members/{$strangerMember->id}", ['role' => 'admin'])->assertStatus(404);
        $this->deleteJson("/api/members/{$strangerMember->id}")->assertStatus(404);

        $this->assertSame($otherWorkspace->id, $strangerMember->team->workspace_id);
        $this->assertDatabaseHas('team_members', ['id' => $strangerMember->id]);
    }

    public function test_workspaces_lists_memberships_and_switching_moves_the_pointer(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        $own = $this->workspaceOf($bob, 'Bob HQ');

        $this->postJson('/api/members', ['email' => 'bob@example.test', 'role' => 'member'])->assertStatus(201);

        Sanctum::actingAs($bob);

        $list = $this->getJson('/api/workspaces')->assertOk()->json('data');
        $this->assertCount(2, $list);
        $this->assertTrue(collect($list)->firstWhere('id', $own->id)['current']);
        $this->assertFalse(collect($list)->firstWhere('id', $this->workspace->id)['current']);

        $this->postJson("/api/workspaces/{$this->workspace->id}/switch")->assertOk();

        $this->assertSame($this->workspace->id, $bob->fresh()->current_workspace_id);
        $this->getJson('/api/auth/me')->assertJsonPath('data.workspace.id', $this->workspace->id);
        $this->assertTrue(collect($this->getJson('/api/workspaces')->json('data'))->firstWhere('id', $this->workspace->id)['current']);
    }

    public function test_switching_to_a_foreign_workspace_is_a_404(): void
    {
        $stranger = User::factory()->create(['email' => 'stranger@example.test']);
        $foreign = $this->workspaceOf($stranger);

        $this->postJson("/api/workspaces/{$foreign->id}/switch")->assertStatus(404);

        $this->assertNull($this->admin->fresh()->current_workspace_id);
    }

    public function test_an_admin_renames_the_workspace(): void
    {
        $this->patchJson("/api/workspaces/{$this->workspace->id}", ['name' => 'Acme Labs'])
            ->assertOk()
            ->assertJsonPath('data.name', 'Acme Labs');

        $this->assertSame('Acme Labs', $this->workspace->fresh()->name);
    }

    public function test_a_member_cannot_rename_the_workspace(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);

        Sanctum::actingAs($bob);

        $this->patchJson("/api/workspaces/{$this->workspace->id}", ['name' => 'Autre nom'])->assertStatus(403);
        $this->assertSame('Acme', $this->workspace->fresh()->name);
    }

    public function test_renaming_a_foreign_workspace_is_a_404(): void
    {
        $stranger = User::factory()->create(['email' => 'stranger@example.test']);
        $foreign = $this->workspaceOf($stranger);

        $this->patchJson("/api/workspaces/{$foreign->id}", ['name' => 'Autre nom'])->assertStatus(404);
        $this->assertSame('Elsewhere', $foreign->fresh()->name);
    }

    public function test_a_workspace_name_is_required(): void
    {
        $this->patchJson("/api/workspaces/{$this->workspace->id}", ['name' => ''])->assertStatus(422);
    }
}
