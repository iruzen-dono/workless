<?php

namespace Tests\Feature;

use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A key has its own ceiling (#PHASE 3). The instance-wide bucket is per user,
 * so without this a leaked key could hammer the API until the process gave up,
 * and two keys on one machine shared a quota that belonged to neither.
 */
class ApiKeyQuotaTest extends TestCase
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
     * @param  array<string, mixed>  $extra
     */
    private function createKey(string $name, array $extra = []): string
    {
        $response = $this->postJson('/api/keys', ['name' => $name] + $extra)->assertStatus(201);

        return $response->json('data.key');
    }

    private function asKey(string $key): static
    {
        Auth::forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$key);
    }

    public function test_a_key_is_refused_past_its_own_limit(): void
    {
        $key = $this->createKey('tight', ['rate_limit' => 2]);

        $this->asKey($key)->getJson('/api/workflows')->assertOk();
        $this->asKey($key)->getJson('/api/workflows')->assertOk();

        $blocked = $this->asKey($key)->getJson('/api/workflows');

        $blocked->assertStatus(429);
        $blocked->assertHeader('X-RateLimit-Limit', '2');
        $this->assertNotNull($blocked->headers->get('Retry-After'));
        $this->assertStringContainsString('2 requests per minute', $blocked->json('message'));
    }

    public function test_two_keys_do_not_share_a_quota(): void
    {
        $first = $this->createKey('first', ['rate_limit' => 1]);
        $second = $this->createKey('second', ['rate_limit' => 1]);

        $this->asKey($first)->getJson('/api/workflows')->assertOk();
        $this->asKey($first)->getJson('/api/workflows')->assertStatus(429);

        // The second key never spent its budget, so it is not affected.
        $this->asKey($second)->getJson('/api/workflows')->assertOk();
    }

    public function test_a_key_without_an_explicit_limit_uses_the_instance_default(): void
    {
        config(['workless.rate_limits.api' => 1]);

        $key = $this->createKey('default');

        $this->asKey($key)->getJson('/api/workflows')->assertOk();
        $this->asKey($key)->getJson('/api/workflows')->assertStatus(429);
    }

    public function test_the_creation_response_carries_the_effective_quota(): void
    {
        $response = $this->postJson('/api/keys', ['name' => 'shown', 'rate_limit' => 30])
            ->assertStatus(201);

        $this->assertSame(30, $response->json('data.rate_limit'));
        $this->assertSame(30, $response->json('data.quota'));

        $default = $this->postJson('/api/keys', ['name' => 'implicit'])->assertStatus(201);
        $this->assertNull($default->json('data.rate_limit'));
        $this->assertSame((int) config('workless.rate_limits.api'), $default->json('data.quota'));
    }

    public function test_an_absurd_limit_is_refused_at_creation(): void
    {
        $this->postJson('/api/keys', ['name' => 'zero', 'rate_limit' => 0])
            ->assertStatus(422)
            ->assertJsonValidationErrors('rate_limit');
    }

    public function test_the_quota_is_visible_when_listing_keys(): void
    {
        $this->createKey('listed', ['rate_limit' => 45]);

        $listed = $this->getJson('/api/keys')->assertOk();

        $this->assertSame(45, $listed->json('data.0.rate_limit'));
        $this->assertSame(45, $listed->json('data.0.quota'));
    }
}
