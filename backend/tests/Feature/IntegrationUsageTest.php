<?php

namespace Tests\Feature;

use App\Models\Integration;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The integrations page must not be decorative: a credential stored once per
 * workspace has to be used by the steps that need it, without the step carrying
 * a copy of the secret.
 */
class IntegrationUsageTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workspace $otherWorkspace;

    private StepRunnerService $runner;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $this->otherWorkspace = Workspace::factory()->create();

        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);

        Sanctum::actingAs($user);

        $this->runner = new StepRunnerService;
    }

    /**
     * @param  array<string, mixed>  $config
     */
    private function connect(Workspace $workspace, string $type, array $config): Integration
    {
        return Integration::create([
            'workspace_id' => $workspace->id,
            'type' => $type,
            'config_encrypted' => encrypt(json_encode($config)),
        ]);
    }

    public function test_connecting_an_integration_accepts_the_config_envelope(): void
    {
        $this->postJson('/api/integrations/slack/connect', [
            'config' => ['webhook_url' => 'https://hooks.slack.com/services/T000/B000/X'],
        ])
            ->assertStatus(201)
            ->assertJsonPath('data.type', 'slack');

        $list = $this->getJson('/api/integrations')->assertOk();

        $this->assertCount(1, $list->json('data'));
        // The secret never comes back out.
        $this->assertStringNotContainsString('hooks.slack.com', $list->getContent());
    }

    public function test_connecting_with_a_flat_payload_is_refused(): void
    {
        // The shape the web client used to send: every connect failed with 422.
        $this->postJson('/api/integrations/slack/connect', [
            'webhook_url' => 'https://hooks.slack.com/services/T000/B000/X',
        ])->assertStatus(422);
    }

    public function test_a_slack_step_uses_the_connected_integration(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('ok', 200)]);
        $this->connect($this->workspace, 'slack', ['webhook_url' => 'https://hooks.slack.com/services/T000/B000/INTEGRATION']);

        $result = $this->runner->run('slack_message', [], ['text' => 'Build failed'], $this->workspace->id);

        $this->assertTrue($result['success'], json_encode($result));
        Http::assertSent(fn ($request) => str_contains($request->url(), 'hooks.slack.com/services/T000/B000/INTEGRATION'));
    }

    public function test_the_step_config_wins_over_the_integration(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('ok', 200)]);
        $this->connect($this->workspace, 'slack', ['webhook_url' => 'https://hooks.slack.com/services/T000/B000/INTEGRATION']);

        $this->runner->run('slack_message', [], [
            'text' => 'Build failed',
            'webhook_url' => 'https://hooks.slack.com/services/T000/B000/OVERRIDE',
        ], $this->workspace->id);

        Http::assertSent(fn ($request) => str_contains($request->url(), '/OVERRIDE'));
        Http::assertNotSent(fn ($request) => str_contains($request->url(), '/INTEGRATION'));
    }

    public function test_the_integration_of_another_workspace_is_never_used(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('ok', 200)]);
        $this->connect($this->otherWorkspace, 'slack', ['webhook_url' => 'https://hooks.slack.com/services/T000/B000/OTHER']);

        $result = $this->runner->run('slack_message', [], ['text' => 'Build failed'], $this->workspace->id);

        $this->assertFalse($result['success']);
        $this->assertSame('Slack webhook_url is required.', $result['error']);
        Http::assertNothingSent();
    }

    public function test_a_telegram_step_uses_the_bot_token_from_the_integration(): void
    {
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true], 200)]);
        $this->connect($this->workspace, 'telegram', ['bot_token' => '123456:ABCDEF', 'chat_id' => '42']);

        $result = $this->runner->run('telegram_message', [], ['text' => 'Deployed'], $this->workspace->id);

        $this->assertTrue($result['success'], json_encode($result));
        Http::assertSent(fn ($request) => str_contains($request->url(), 'api.telegram.org/bot123456:ABCDEF'));
    }

    public function test_an_ai_step_uses_the_provider_key_from_the_integration(): void
    {
        Http::fake([
            'api.openai.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'triaged']]],
            ], 200),
        ]);

        $this->connect($this->workspace, 'openai', ['api_key' => 'sk-from-integration']);

        $result = $this->runner->run('ai', [], [
            'provider' => 'openai',
            'prompt' => 'Classify this ticket',
        ], $this->workspace->id);

        $this->assertTrue($result['success'], json_encode($result));
        Http::assertSent(function ($request) {
            return str_contains($request->url(), 'api.openai.com')
                && $request->hasHeader('Authorization', 'Bearer sk-from-integration');
        });
    }

    public function test_an_http_step_can_name_an_integration_and_gets_its_bearer_token(): void
    {
        // The target guard resolves the host before any request; on a runner
        // whose DNS hiccups, this test would fail for a reason it is not
        // about. The question here is the bearer token, so the address check
        // is opted out the same way the SMTP test does.
        config(['workless.http.allow_private' => true]);

        Http::fake(['api.github.com/*' => Http::response(['login' => 'iruzen-dono'], 200)]);
        $this->connect($this->workspace, 'github', ['token' => 'ghp_workspace_token']);

        $result = $this->runner->run('http_request', [], [
            'url' => 'https://api.github.com/user',
            'integration' => 'github',
        ], $this->workspace->id);

        $this->assertTrue($result['success'], json_encode($result));
        Http::assertSent(fn ($request) => $request->hasHeader('Authorization', 'Bearer ghp_workspace_token'));
    }

    public function test_an_email_step_sends_through_the_smtp_integration(): void
    {
        // An SMTP server on 127.0.0.1 is exactly what the opt-in is for.
        config(['workless.http.allow_private' => true]);

        // Port 1 is closed: the attempt has to reach the host from the
        // integration, which is exactly what a passing test cannot hide.
        $this->connect($this->workspace, 'smtp', [
            'host' => '127.0.0.1',
            'port' => 1,
            'username' => 'mailer',
            'password' => 'secret',
        ]);

        $result = $this->runner->run('email', [], [
            'to' => 'ops@workless.test',
            'subject' => 'Deploy finished',
            'body' => 'All good.',
        ], $this->workspace->id);

        // The dedicated mailer was configured from the credential, not from the
        // application mail settings.
        $this->assertSame('127.0.0.1', config('mail.mailers.integration.host'));
        $this->assertSame(1, config('mail.mailers.integration.port'));
        $this->assertSame('mailer', config('mail.mailers.integration.username'));

        // And the message went to that transport, so delivery fails here.
        $this->assertFalse($result['success']);
        $this->assertStringContainsString('127.0.0.1', (string) ($result['error'] ?? ''));
    }

    public function test_an_email_step_without_integration_keeps_the_application_mailer(): void
    {
        Mail::fake();

        $result = $this->runner->run('email', [], [
            'to' => 'ops@workless.test',
            'subject' => 'Deploy finished',
            'body' => 'All good.',
        ], $this->workspace->id);

        $this->assertTrue($result['success'], json_encode($result));
        $this->assertNull(config('mail.mailers.integration'));
    }

    public function test_a_full_execution_resolves_the_integration_through_the_dispatcher(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('ok', 200)]);
        $this->connect($this->workspace, 'slack', ['webhook_url' => 'https://hooks.slack.com/services/T000/B000/DISPATCH']);

        $workflow = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'status' => 'active',
        ]);

        Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'slack_message',
            'label' => 'Notify',
            // No webhook_url on purpose: it must come from the integration.
            'config' => ['text' => 'Workflow finished'],
        ]);

        $this->postJson("/api/workflows/{$workflow->id}/execute")->assertStatus(201);

        Http::assertSent(fn ($request) => str_contains($request->url(), '/DISPATCH'));
    }

    public function test_a_step_without_workspace_never_reads_credentials(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('ok', 200)]);
        $this->connect($this->workspace, 'slack', ['webhook_url' => 'https://hooks.slack.com/services/T000/B000/INTEGRATION']);

        $result = $this->runner->run('slack_message', [], ['text' => 'Build failed']);

        $this->assertFalse($result['success']);
        Http::assertNothingSent();
    }

    public function test_connecting_smtp_through_the_endpoint_feeds_the_email_step(): void
    {
        config(['workless.http.allow_private' => true]);

        // The payload the integrations page actually sends (type `smtp`).
        $this->postJson('/api/integrations/smtp/connect', [
            'config' => ['host' => '127.0.0.1', 'port' => 1, 'username' => 'mailer', 'password' => 'secret'],
        ])->assertStatus(201)->assertJsonPath('data.type', 'smtp');

        $this->runner->run('email', [], [
            'to' => 'ops@workless.test',
            'subject' => 'Deploy finished',
            'body' => 'All good.',
        ], $this->workspace->id);

        $this->assertSame('127.0.0.1', config('mail.mailers.integration.host'));
        $this->assertSame('mailer', config('mail.mailers.integration.username'));
    }

    public function test_an_smtp_host_on_a_private_network_is_refused_without_the_opt_in(): void
    {
        $this->connect($this->workspace, 'smtp', [
            'host' => '127.0.0.1',
            'port' => 1,
            'username' => 'mailer',
            'password' => 'secret',
        ]);

        $result = $this->runner->run('email', [], [
            'to' => 'ops@workless.test',
            'subject' => 'Deploy finished',
            'body' => 'All good.',
        ], $this->workspace->id);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);
        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', $result['error']);
        $this->assertNull(config('mail.mailers.integration'));
    }

    public function test_the_integrations_list_exposes_used_by_step_types(): void
    {
        $this->connect($this->workspace, 'smtp', ['host' => 'smtp.example.com']);

        $list = $this->getJson('/api/integrations')->assertOk();

        $this->assertSame(['email', 'email_send'], $list->json('data.0.used_by_step_types'));
    }
}
