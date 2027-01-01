<?php

namespace Tests\Feature;

use App\Models\Invitation;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Invitation links: an admin mints a token for an address without an account,
 * the invitee reads the public page with that token, and accepting it (signed
 * in, same address) makes the workspace the member's current one.
 */
class InvitationTest extends TestCase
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

    /** @return array{id: int, url: string, token: string} */
    private function invite(string $email, string $role = 'member'): array
    {
        $response = $this->postJson('/api/invitations', ['email' => $email, 'role' => $role])
            ->assertStatus(201);

        $url = (string) $response->json('data.url');

        return [
            'id' => (int) $response->json('data.id'),
            'url' => $url,
            'token' => substr($url, strrpos($url, '/') + 1),
        ];
    }

    public function test_an_admin_creates_an_invitation_link(): void
    {
        $invite = $this->invite('charlie@example.test', 'admin');

        $this->assertStringEndsWith('/invite/'.$invite['token'], $invite['url']);
        $this->assertDatabaseHas('invitations', [
            'id' => $invite['id'],
            'workspace_id' => $this->workspace->id,
            'email' => 'charlie@example.test',
            'role' => 'admin',
            'token_hash' => hash('sha256', $invite['token']),
        ]);
        // The plaintext token never lands in the database.
        $this->assertDatabaseMissing('invitations', ['token_hash' => $invite['token']]);
    }

    public function test_a_member_cannot_create_an_invitation(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);
        Sanctum::actingAs($bob);

        $this->postJson('/api/invitations', ['email' => 'charlie@example.test', 'role' => 'member'])
            ->assertStatus(403);
    }

    public function test_inviting_an_existing_member_is_a_conflict(): void
    {
        $bob = User::factory()->create(['email' => 'bob@example.test']);
        TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);

        $this->postJson('/api/invitations', ['email' => 'bob@example.test', 'role' => 'member'])
            ->assertStatus(409);
    }

    public function test_a_pending_invitation_for_the_same_address_is_a_conflict(): void
    {
        $this->invite('charlie@example.test');

        $this->postJson('/api/invitations', ['email' => 'charlie@example.test', 'role' => 'member'])
            ->assertStatus(409);
    }

    public function test_the_invitation_page_is_public_and_names_the_role_and_workspace(): void
    {
        $invite = $this->invite('charlie@example.test', 'admin');

        auth()->forgetGuards();

        $this->getJson('/api/invitations/'.$invite['token'])
            ->assertOk()
            ->assertJsonPath('data.email', 'charlie@example.test')
            ->assertJsonPath('data.role', 'admin')
            ->assertJsonPath('data.workspace.name', 'Acme')
            ->assertJsonPath('data.valid', true);
    }

    public function test_an_unknown_token_is_a_404(): void
    {
        $this->getJson('/api/invitations/not-a-real-token')->assertStatus(404);
    }

    public function test_the_invitee_accepts_and_lands_in_the_workspace(): void
    {
        $charlie = User::factory()->create(['email' => 'charlie@example.test']);
        $this->workspaceOf($charlie, 'Charlie HQ');

        $invite = $this->invite('charlie@example.test');

        Sanctum::actingAs($charlie);
        $this->postJson('/api/invitations/'.$invite['token'].'/accept')
            ->assertOk()
            ->assertJsonPath('data.id', $this->workspace->id);

        $this->assertDatabaseHas('team_members', [
            'team_id' => $this->team->id,
            'user_id' => $charlie->id,
            'role' => 'member',
        ]);
        $this->assertSame($this->workspace->id, $charlie->fresh()->current_workspace_id);
        $this->assertNotNull(Invitation::find($invite['id'])->accepted_at);
    }

    public function test_another_address_cannot_accept_the_invitation(): void
    {
        $mallory = User::factory()->create(['email' => 'mallory@example.test']);
        $this->workspaceOf($mallory);

        $invite = $this->invite('charlie@example.test');

        Sanctum::actingAs($mallory);
        $this->postJson('/api/invitations/'.$invite['token'].'/accept')->assertStatus(403);
        $this->assertDatabaseCount('team_members', 2); // the admin of Acme + Mallory's own
    }

    public function test_an_expired_invitation_cannot_be_accepted(): void
    {
        $charlie = User::factory()->create(['email' => 'charlie@example.test']);
        $this->workspaceOf($charlie);

        $invite = $this->invite('charlie@example.test');
        Invitation::where('id', $invite['id'])->update(['expires_at' => now()->subMinute()]);

        Sanctum::actingAs($charlie);
        $this->postJson('/api/invitations/'.$invite['token'].'/accept')->assertStatus(422);
    }

    public function test_an_invitation_cannot_be_accepted_twice(): void
    {
        $charlie = User::factory()->create(['email' => 'charlie@example.test']);
        $this->workspaceOf($charlie);

        $invite = $this->invite('charlie@example.test');

        Sanctum::actingAs($charlie);
        $this->postJson('/api/invitations/'.$invite['token'].'/accept')->assertOk();
        $this->postJson('/api/invitations/'.$invite['token'].'/accept')->assertStatus(409);
    }

    public function test_an_admin_revokes_an_invitation(): void
    {
        $invite = $this->invite('charlie@example.test');

        $this->deleteJson('/api/invitations/'.$invite['id'])->assertNoContent();
        $this->getJson('/api/invitations/'.$invite['token'])->assertStatus(404);
    }

    public function test_the_invitation_list_is_admin_only(): void
    {
        $this->invite('charlie@example.test');

        $this->getJson('/api/invitations')->assertOk()->assertJsonPath('data.0.email', 'charlie@example.test');

        $bob = User::factory()->create(['email' => 'bob@example.test']);
        TeamMember::factory()->create(['team_id' => $this->team->id, 'user_id' => $bob->id, 'role' => 'member']);
        Sanctum::actingAs($bob);

        $this->getJson('/api/invitations')->assertStatus(403);
    }

    public function test_an_expired_invitation_stays_listed_and_can_be_revoked(): void
    {
        $invite = $this->invite('charlie@example.test');
        Invitation::where('id', $invite['id'])->update(['expires_at' => now()->subMinute()]);

        $row = collect($this->getJson('/api/invitations')->assertOk()->json('data'))
            ->firstWhere('id', $invite['id']);

        $this->assertNotNull($row, 'une invitation expirée reste visible');
        $this->assertTrue($row['expired']);

        $this->deleteJson('/api/invitations/'.$invite['id'])->assertNoContent();
        $this->assertDatabaseMissing('invitations', ['id' => $invite['id']]);
    }
}
