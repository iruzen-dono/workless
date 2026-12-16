<?php

namespace Tests\Feature;

use App\Models\ApiKey;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workspace;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Revoke-then-create leaves a window with no key at all, and that window is
 * exactly why people keep a compromised key alive. Rotation is one transaction:
 * the new key carries the same contract, the old one dies, and there is never a
 * moment with two live secrets.
 */
class ApiKeyRotationTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Workspace $workspace;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $this->user->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($this->user);
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array{id: int, key: string}
     */
    private function createKey(string $name = 'CI', array $overrides = []): array
    {
        $response = $this->postJson('/api/keys', array_merge(['name' => $name], $overrides))
            ->assertStatus(201);

        return ['id' => $response->json('data.id'), 'key' => $response->json('data.key')];
    }

    private function asKey(string $key): static
    {
        // Drop the acting session: the key must authenticate on its own.
        Auth::forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$key);
    }

    public function test_rotation_keeps_the_contract_and_kills_the_old_key(): void
    {
        $created = $this->createKey('Nightly import', [
            'rate_limit' => 300,
            'expires_at' => now()->addDays(7)->toDateTimeString(),
        ]);

        $old = ApiKey::query()->findOrFail($created['id']);

        $data = $this->postJson("/api/keys/{$created['id']}/rotate")->assertStatus(201)->json('data');

        $this->assertNotSame($created['id'], $data['id'], 'a rotation mints a new key');
        $this->assertSame($created['id'], $data['rotated_from']);
        $this->assertSame('Nightly import', $data['name']);
        $this->assertSame(300, $data['rate_limit']);
        $this->assertSame(300, $data['quota'], 'the ceiling is the effective one');
        $this->assertSame(
            $old->expires_at?->toDateTimeString(),
            Carbon::parse($data['expires_at'])->toDateTimeString()
        );
        $this->assertStringStartsWith(ApiKey::TOKEN_PREFIX, $data['key']);

        $this->assertDatabaseMissing('api_keys', ['id' => $created['id']]);

        // Two live secrets never overlap, and the old one is dead now.
        $this->asKey($created['key'])->getJson('/api/workflows')->assertUnauthorized();
        $this->asKey($data['key'])->getJson('/api/workflows')->assertOk();
    }

    public function test_rotation_copies_the_instance_default_when_no_ceiling_was_set(): void
    {
        $created = $this->createKey('Default ceiling');

        $data = $this->postJson("/api/keys/{$created['id']}/rotate")->assertStatus(201)->json('data');

        $this->assertNull($data['rate_limit'], 'still "whatever the instance says"');
        $this->assertSame((int) config('workless.rate_limits.api'), $data['quota']);
    }

    public function test_another_workspaces_key_is_not_found(): void
    {
        $theirs = ApiKey::query()->create([
            'workspace_id' => Workspace::factory()->create()->id,
            'name' => 'Theirs',
            'key_hash' => ApiKey::hashToken('theirs-secret'),
        ]);

        $this->postJson("/api/keys/{$theirs->id}/rotate")->assertNotFound();

        $this->assertDatabaseHas('api_keys', ['id' => $theirs->id]);
    }

    public function test_an_expired_key_cannot_be_rotated(): void
    {
        $expired = ApiKey::query()->create([
            'workspace_id' => $this->workspace->id,
            'name' => 'Old',
            'key_hash' => ApiKey::hashToken(ApiKey::generateToken()),
            'expires_at' => now()->subDay(),
        ]);

        $this->postJson("/api/keys/{$expired->id}/rotate")
            ->assertStatus(422)
            ->assertJsonPath('message', 'This key is expired or revoked; create a new one instead of rotating it.');

        $this->assertDatabaseHas('api_keys', ['id' => $expired->id]);
    }

    public function test_rotating_keeps_the_spent_rate_limit_window(): void
    {
        $created = $this->createKey('Throttled', ['rate_limit' => 2]);

        // Spend the window the way the middleware does: on the key's own bucket.
        $old = ApiKey::query()->findOrFail($created['id']);
        $bucket = 'api-key:'.($old->rate_bucket ?: $old->id);
        RateLimiter::hit($bucket, 60);
        RateLimiter::hit($bucket, 60);

        $data = $this->postJson("/api/keys/{$created['id']}/rotate")->assertStatus(201)->json('data');

        // Created before any `asKey()`: that helper pins an Authorization header
        // on the test case for the rest of the test.
        $other = $this->createKey('Fresh', ['rate_limit' => 2]);

        // Same bucket: a throttled caller does not get a fresh window by
        // rotating the secret it was given.
        $this->asKey($data['key'])->getJson('/api/workflows')->assertStatus(429);

        // A brand-new key is not dragged into that bucket.
        $this->asKey($other['key'])->getJson('/api/workflows')->assertOk();
    }

    public function test_a_member_cannot_rotate_a_key(): void
    {
        $created = $this->createKey('Admin only');

        $member = User::factory()->create();
        TeamMember::factory()->create([
            'team_id' => Team::query()->where('workspace_id', $this->workspace->id)->firstOrFail()->id,
            'user_id' => $member->id,
            'role' => 'member',
        ]);

        Sanctum::actingAs($member);

        $this->postJson("/api/keys/{$created['id']}/rotate")->assertForbidden();

        $this->assertDatabaseHas('api_keys', ['id' => $created['id']]);
    }
}
