<?php

namespace Tests\Feature;

use App\Models\AssistantSetting;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The Assistant is not one transport. A workspace may pick its own agent
 * (Hermes, Claude Code, an HTTP bridge) or bring a provider key (Claude, GPT,
 * Gemini, custom). What is checked here is the seam: settings are admin-only,
 * a key is write-only and stays encrypted, and each backend is the one really
 * used when a question is asked.
 */
class AssistantSettingsTest extends TestCase
{
    use RefreshDatabase;

    private function member(Workspace $workspace, string $role = 'admin'): User
    {
        $user = User::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => $role]);

        return $user;
    }

    private function fakeAgentBinary(): string
    {
        return PHP_BINARY.' '.base_path('tests/Fixtures/fake-agent.php');
    }

    public function test_the_default_is_the_instance_configuration(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->getJson('/api/assistant/settings')
            ->assertOk()
            ->assertJsonPath('data.backend', 'env')
            ->assertJsonPath('data.api.has_api_key', false)
            ->assertJsonPath('data.agent.has_api_key', false);
    }

    public function test_an_admin_saves_a_provider_key_and_the_api_never_gives_it_back(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $response = $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-test-value', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk();

        $response->assertJsonPath('data.backend', 'api')
            ->assertJsonPath('data.api.provider', 'anthropic')
            ->assertJsonPath('data.api.model', 'claude-sonnet-4-5')
            ->assertJsonPath('data.api.has_api_key', true);

        $this->assertStringNotContainsString('sk-ant-test-value', $response->getContent());

        // The column is encrypted: the key does not sit in the row in clear.
        $raw = (string) DB::table('assistant_settings')->where('workspace_id', $workspace->id)->value('config');
        $this->assertStringNotContainsString('sk-ant-test-value', $raw);
    }

    public function test_a_blank_key_field_keeps_the_stored_one(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-first', 'model' => 'claude-3-5-haiku-latest'],
        ])->assertOk();

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => '', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk()->assertJsonPath('data.api.has_api_key', true);

        $config = AssistantSetting::query()->where('workspace_id', $workspace->id)->first()->config;

        $this->assertSame('sk-ant-first', $config['api']['api_key']);
        $this->assertSame('claude-sonnet-4-5', $config['api']['model']);
    }

    public function test_switching_provider_with_a_blank_field_does_not_carry_the_old_key(): void
    {
        // #208: the form never gets the key back, so changing the provider
        // leaves the field blank — and the previous vendor's key was kept and
        // then sent to the new vendor's endpoint on the next question.
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-secret'],
        ])->assertOk();

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'gemini', 'api_key' => ''],
        ])->assertOk()->assertJsonPath('data.api.has_api_key', false);

        $config = AssistantSetting::query()->where('workspace_id', $workspace->id)->first()->config;

        $this->assertSame('gemini', $config['api']['provider']);
        $this->assertSame('', $config['api']['api_key']);
    }

    public function test_switching_back_to_env_drops_the_stored_provider_key(): void
    {
        // #207: the key stayed in the row after the workspace stopped using
        // provider keys, and `has_api_key` kept reporting it.
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-secret'],
        ])->assertOk();

        $this->putJson('/api/assistant/settings', ['backend' => 'env'])
            ->assertOk()
            ->assertJsonPath('data.api.has_api_key', false)
            ->assertJsonPath('cleared', ['api']);

        $config = AssistantSetting::query()->where('workspace_id', $workspace->id)->first()->config;

        $this->assertArrayNotHasKey('api', $config);
    }

    public function test_an_agent_keeps_its_token_only_on_the_same_transport(): void
    {
        // The same rule as #208 for the agent: a token pasted for Hermes must
        // not travel to a custom bridge URL, and the other way round.
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'hermes', 'api_key' => 'hermes-token'],
        ])->assertOk();

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'hermes', 'api_key' => ''],
        ])->assertOk()->assertJsonPath('data.agent.has_api_key', true);

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'http', 'base_url' => 'http://bridge.test/v1', 'api_key' => ''],
        ])->assertOk()->assertJsonPath('data.agent.has_api_key', false);

        $config = AssistantSetting::query()->where('workspace_id', $workspace->id)->first()->config;

        $this->assertSame('', $config['agent']['api_key']);
    }

    public function test_a_member_cannot_change_the_settings(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace, 'member'));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'openai', 'api_key' => 'sk-x'],
        ])->assertForbidden();

        $this->assertSame(0, AssistantSetting::count());
    }

    public function test_an_http_agent_needs_a_base_url(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'http'],
        ])->assertStatus(422)->assertJsonValidationErrors('agent.base_url');
    }

    public function test_an_api_backend_answers_without_any_agent(): void
    {
        config([
            'workless.agent.enabled' => false,
            'workless.assistant.enabled' => true,
            'workless.http.allow_private' => true,
        ]);

        Http::fake([
            'api.anthropic.com/*' => Http::response([
                'model' => 'claude-sonnet-4-5',
                'content' => [['type' => 'text', 'text' => 'Deux workflows sont actifs.']],
                'usage' => ['input_tokens' => 10, 'output_tokens' => 5],
            ]),
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-key', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk();

        // The instance has no agent at all: the workspace's own key is enough.
        $this->getJson('/api/assistant/messages')
            ->assertOk()
            ->assertJsonPath('meta.enabled', true);

        $response = $this->postJson('/api/assistant/messages', ['content' => 'Combien de workflows ?'])->assertCreated();

        $this->assertSame('Deux workflows sont actifs.', $response->json('data.1.content'));
        $this->assertSame('anthropic', $response->json('data.1.transport'));
        $this->assertNull($response->json('data.1.error'));

        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://api.anthropic.com/')
            && $request->hasHeader('x-api-key', 'sk-ant-key')
            && $request['model'] === 'claude-sonnet-4-5');
    }

    public function test_the_prompt_reaches_the_provider_verbatim(): void
    {
        config(['workless.assistant.enabled' => true, 'workless.http.allow_private' => true]);

        Http::fake([
            'api.openai.com/*' => Http::response([
                'model' => 'gpt-4o-mini',
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        $workspace = Workspace::factory()->create(['name' => 'Ops']);
        Sanctum::actingAs($this->member($workspace));

        // A name a naive interpolation would rewrite to nothing.
        Workflow::factory()->create([
            'workspace_id' => $workspace->id,
            'name' => 'Nightly {{input}} report',
            'status' => 'active',
        ]);

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'openai', 'api_key' => 'sk-openai-key'],
        ])->assertOk();

        $this->postJson('/api/assistant/messages', ['content' => 'Résume.'])->assertCreated();

        Http::assertSent(function ($request) {
            $prompt = (string) $request['messages'][0]['content'];

            return $request->url() === 'https://api.openai.com/v1/chat/completions'
                && str_contains($prompt, 'Nightly {{input}} report');
        });
    }

    public function test_an_agent_backend_uses_the_binary_the_workspace_chose(): void
    {
        config(['workless.agent.enabled' => true, 'workless.assistant.enabled' => true]);

        $workspace = Workspace::factory()->create(['name' => 'Ops']);
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'hermes', 'binary' => $this->fakeAgentBinary()],
        ])->assertOk();

        $response = $this->postJson('/api/assistant/messages', ['content' => 'Bonjour'])->assertCreated();

        $this->assertStringContainsString('ANSWER:', $response->json('data.1.content'));
        $this->assertSame('cli', $response->json('data.1.transport'));
    }

    public function test_a_claude_code_agent_is_called_in_print_mode(): void
    {
        config(['workless.agent.enabled' => true, 'workless.assistant.enabled' => true]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'claude_code', 'binary' => $this->fakeAgentBinary()],
        ])->assertOk();

        $response = $this->postJson('/api/assistant/messages', ['content' => 'go [emit:argv]'])->assertCreated();

        $content = (string) $response->json('data.1.content');

        // The fixture echoes the argv it was given: -p, not Hermes' -z.
        $this->assertStringContainsString('"-p"', $content);
        $this->assertStringNotContainsString('"-z"', $content);
    }

    public function test_an_http_bridge_agent_uses_the_saved_url_and_key(): void
    {
        config([
            'workless.agent.enabled' => true,
            'workless.assistant.enabled' => true,
            'workless.http.allow_private' => true,
        ]);

        Http::fake([
            'bridge.test/*' => Http::response([
                'choices' => [['message' => ['content' => 'Réponse du bridge']]],
            ]),
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'http', 'base_url' => 'http://bridge.test/v1', 'api_key' => 'bridge-token'],
        ])->assertOk();

        $response = $this->postJson('/api/assistant/messages', ['content' => 'Salut'])->assertCreated();

        $this->assertSame('Réponse du bridge', $response->json('data.1.content'));
        $this->assertSame('http', $response->json('data.1.transport'));

        Http::assertSent(fn ($request) => $request->url() === 'http://bridge.test/v1/chat/completions'
            && $request->hasHeader('Authorization', 'Bearer bridge-token'));
    }

    public function test_a_private_bridge_url_is_refused_without_the_opt_in(): void
    {
        config([
            'workless.agent.enabled' => true,
            'workless.assistant.enabled' => true,
            'workless.http.allow_private' => false,
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'agent',
            'agent' => ['kind' => 'http', 'base_url' => 'http://127.0.0.1:8645/v1'],
        ])->assertOk();

        $response = $this->postJson('/api/assistant/messages', ['content' => 'Salut'])->assertCreated();

        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', (string) $response->json('data.1.error'));
    }

    public function test_clearing_the_settings_goes_back_to_the_instance_env(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'openai', 'api_key' => 'sk-x'],
        ])->assertOk();

        $this->deleteJson('/api/assistant/settings')->assertOk();

        $this->assertSame(0, AssistantSetting::count());

        $this->getJson('/api/assistant/settings')->assertOk()->assertJsonPath('data.backend', 'env');
    }

    public function test_the_settings_belong_to_their_workspace(): void
    {
        $workspaceA = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspaceA));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-a'],
        ])->assertOk();

        $workspaceB = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspaceB));

        $this->getJson('/api/assistant/settings')->assertOk()->assertJsonPath('data.backend', 'env');
    }

    public function test_the_test_endpoint_answers_with_the_provider_round_trip(): void
    {
        config([
            'workless.agent.enabled' => false,
            'workless.assistant.enabled' => true,
            'workless.http.allow_private' => true,
        ]);

        Http::fake([
            'api.anthropic.com/*' => Http::response([
                'model' => 'claude-sonnet-4-5',
                'content' => [['type' => 'text', 'text' => 'ok']],
                'usage' => ['input_tokens' => 1, 'output_tokens' => 1],
            ]),
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->postJson('/api/assistant/settings/test', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-key', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk()
            ->assertJsonPath('data.ok', true)
            ->assertJsonPath('data.reply', 'ok');

        // Trying is not saving: the workspace still runs on the instance env.
        $this->assertSame(0, AssistantSetting::query()->where('workspace_id', $workspace->id)->count());
    }

    public function test_the_test_endpoint_uses_the_stored_key_when_the_field_is_blank(): void
    {
        config(['workless.agent.enabled' => false, 'workless.assistant.enabled' => true]);

        Http::fake([
            'api.anthropic.com/*' => Http::response([
                'model' => 'claude-sonnet-4-5',
                'content' => [['type' => 'text', 'text' => 'ok']],
            ]),
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-key', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk();

        $this->postJson('/api/assistant/settings/test', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => '', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk()->assertJsonPath('data.ok', true);

        Http::assertSent(fn ($request) => $request->hasHeader('x-api-key', 'sk-ant-key'));
    }

    public function test_the_test_endpoint_reports_the_transport_error(): void
    {
        config([
            'workless.agent.enabled' => false,
            'workless.assistant.enabled' => true,
        ]);

        Http::fake([
            'api.openai.com/*' => Http::response(['error' => ['message' => 'Incorrect API key provided']], 401),
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $response = $this->postJson('/api/assistant/settings/test', [
            'backend' => 'api',
            'api' => ['provider' => 'openai', 'api_key' => 'sk-wrong', 'model' => 'gpt-4o-mini'],
        ])->assertOk()->assertJsonPath('data.ok', false);

        $this->assertNotEmpty($response->json('data.error'));
    }

    public function test_the_test_endpoint_is_admin_only(): void
    {
        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace, 'member'));

        $this->postJson('/api/assistant/settings/test', ['backend' => 'env'])->assertForbidden();
    }
}
