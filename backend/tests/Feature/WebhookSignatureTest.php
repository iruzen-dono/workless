<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\WebhookTrigger;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class WebhookSignatureTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'test-signing-secret';

    private string $token = 'signed-token';

    protected function setUp(): void
    {
        parent::setUp();

        Bus::fake();
    }

    private function trigger(?string $secret = self::SECRET): WebhookTrigger
    {
        $workflow = Workflow::factory()->create(['status' => 'active']);

        return WebhookTrigger::create([
            'workflow_id' => $workflow->id,
            'token' => $this->token,
            'secret' => $secret,
            'is_active' => true,
        ]);
    }

    private function deliver(string $body, ?string $signature): TestResponse
    {
        $headers = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'];

        if ($signature !== null) {
            $headers['HTTP_X_WORKLESS_SIGNATURE'] = $signature;
        }

        return $this->call('POST', "/api/webhook/{$this->token}", [], [], [], $headers, $body);
    }

    public function test_a_valid_signature_is_accepted(): void
    {
        $this->trigger();

        $body = json_encode(['order' => 42]);
        $signature = 'sha256='.hash_hmac('sha256', $body, self::SECRET);

        $this->deliver($body, $signature)->assertOk()->assertJson(['status' => 'accepted']);
        $this->assertSame(1, Execution::count());
    }

    public function test_a_missing_or_wrong_signature_is_rejected(): void
    {
        $this->trigger();

        $body = json_encode(['order' => 42]);

        $this->deliver($body, null)->assertStatus(401);
        $this->deliver($body, 'sha256=deadbeef')->assertStatus(401);
        $this->deliver($body, 'sha256='.hash_hmac('sha256', '{"order":43}', self::SECRET))->assertStatus(401);

        $this->assertSame(0, Execution::count());
    }

    public function test_a_trigger_without_a_secret_keeps_the_legacy_behaviour(): void
    {
        $this->trigger(null);

        $this->deliver(json_encode(['x' => 1]), null)->assertOk();
        $this->assertSame(1, Execution::count());
    }

    public function test_a_new_trigger_is_open_by_url_and_carries_no_secret(): void
    {
        [$user, $workspace] = $this->admin();

        $workflow = Workflow::factory()->create(['workspace_id' => $workspace->id]);

        $created = $this->postJson("/api/workflows/{$workflow->id}/webhooks", [])->assertCreated();

        $this->assertArrayNotHasKey('secret', $created->json('data'));
        $this->assertFalse($created->json('data.signature_enabled'));

        // The point of a URL-only trigger: paste it, POST, it runs.
        $token = $created->json('data.token');
        $this->call('POST', "/api/webhook/{$token}", [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ], json_encode(['text' => 'bonjour']))->assertOk()->assertJson(['status' => 'accepted']);

        $this->assertSame(1, Execution::count());
    }

    public function test_setting_a_secret_makes_the_signature_required_and_shows_it_once(): void
    {
        [$user, $workspace] = $this->admin();

        $workflow = Workflow::factory()->create(['workspace_id' => $workspace->id]);
        $created = $this->postJson("/api/workflows/{$workflow->id}/webhooks", [])->assertCreated();
        $id = $created->json('data.id');
        $token = $created->json('data.token');

        $patched = $this->patchJson("/api/webhooks/{$id}", ['secret' => 'un-secret-de-16-caracteres'])->assertOk();
        $this->assertSame('un-secret-de-16-caracteres', $patched->json('data.secret'));
        $this->assertTrue($patched->json('data.signature_enabled'));

        // Read back: the flag is visible, the secret is not.
        $listed = $this->getJson("/api/workflows/{$workflow->id}/webhooks")->assertOk();
        $this->assertArrayNotHasKey('secret', $listed->json('data.0'));
        $this->assertTrue($listed->json('data.0.signature_enabled'));

        $body = json_encode(['text' => 'bonjour']);
        $this->call('POST', "/api/webhook/{$token}", [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ], $body)->assertStatus(401);

        $this->call('POST', "/api/webhook/{$token}", [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WORKLESS_SIGNATURE' => 'sha256='.hash_hmac('sha256', $body, 'un-secret-de-16-caracteres'),
        ], $body)->assertOk()->assertJson(['status' => 'accepted']);
    }

    public function test_removing_the_secret_opens_the_endpoint_again(): void
    {
        [$user, $workspace] = $this->admin();

        $workflow = Workflow::factory()->create(['workspace_id' => $workspace->id]);
        $created = $this->postJson("/api/workflows/{$workflow->id}/webhooks", [])->assertCreated();
        $id = $created->json('data.id');
        $token = $created->json('data.token');

        $this->patchJson("/api/webhooks/{$id}", ['secret' => 'un-secret-de-16-caracteres'])->assertOk();
        $this->patchJson("/api/webhooks/{$id}", ['secret' => null])->assertOk()
            ->assertJsonPath('data.signature_enabled', false);

        $this->call('POST', "/api/webhook/{$token}", [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ], json_encode(['text' => 'rebonjour']))->assertOk()->assertJson(['status' => 'accepted']);
    }

    /**
     * @return array{0: User, 1: Workspace}
     */
    private function admin(): array
    {
        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => 'admin',
        ]);
        Sanctum::actingAs($user);

        return [$user, $workspace];
    }
}
