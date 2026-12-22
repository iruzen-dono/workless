<?php

namespace Tests\Feature;

use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The Assistant is a chat box only if it knows nothing. What is tested here is
 * that the workspace travels with the question, that the answer is kept, and
 * that one member's conversation is not another's.
 *
 * The agent is a fixture script that echoes its prompt, so a passing test also
 * proves the context (workflow names, run statuses) reached the agent.
 */
class AssistantTest extends TestCase
{
    use RefreshDatabase;

    private function useFakeAgent(): void
    {
        config([
            'workless.agent.enabled' => true,
            'workless.agent.binary' => PHP_BINARY.' '.base_path('tests/Fixtures/fake-agent.php'),
            'workless.assistant.enabled' => true,
        ]);
    }

    private function member(Workspace $workspace, array $attributes = []): User
    {
        $user = User::factory()->create($attributes);
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);

        return $user;
    }

    public function test_it_refuses_when_the_instance_has_it_disabled(): void
    {
        // Explicit, so a WORKLESS_AGENT_ENABLED in the environment of whoever
        // runs the suite cannot turn this test into a green lie.
        config(['workless.agent.enabled' => false, 'workless.assistant.enabled' => false]);

        $workspace = Workspace::factory()->create();
        $user = $this->member($workspace);
        Sanctum::actingAs($user);

        $response = $this->postJson('/api/assistant/messages', ['content' => 'hello'])->assertStatus(503);

        $this->assertStringContainsString('WORKLESS_AGENT_ENABLED', $response->json('message'));
    }

    public function test_it_sends_the_workspace_context_and_keeps_the_answer(): void
    {
        $this->useFakeAgent();

        $workspace = Workspace::factory()->create(['name' => 'Ops']);
        $user = $this->member($workspace);
        Sanctum::actingAs($user);

        Workflow::factory()->create([
            'workspace_id' => $workspace->id,
            'name' => 'Nightly report',
            'status' => 'active',
        ]);

        $response = $this->postJson('/api/assistant/messages', [
            'content' => 'Pourquoi le rapport de nuit a échoué ?',
        ])->assertCreated();

        $question = $response->json('data.0');
        $answer = $response->json('data.1');

        $this->assertSame('user', $question['role']);
        $this->assertSame('assistant', $answer['role']);

        // The fixture echoes its prompt: the context really travelled.
        $this->assertStringContainsString('ANSWER:', $answer['content']);
        $this->assertStringContainsString('Nightly report', $answer['content']);
        $this->assertStringContainsString('Ops', $answer['content']);
        $this->assertSame('cli', $answer['transport']);
        $this->assertNull($answer['error']);
        $this->assertGreaterThanOrEqual(0, $answer['duration_ms']);
    }

    public function test_the_history_travels_with_the_next_question(): void
    {
        $this->useFakeAgent();

        $workspace = Workspace::factory()->create();
        $user = $this->member($workspace);
        Sanctum::actingAs($user);

        $this->postJson('/api/assistant/messages', ['content' => 'first question'])->assertCreated();

        $second = $this->postJson('/api/assistant/messages', ['content' => 'second question'])->assertCreated();

        $this->assertStringContainsString('first question', $second->json('data.1.content'));
        $this->assertStringContainsString('User: second question', $second->json('data.1.content'));
    }

    public function test_the_conversation_is_readable_and_clearable(): void
    {
        $this->useFakeAgent();

        $workspace = Workspace::factory()->create();
        $user = $this->member($workspace);
        Sanctum::actingAs($user);

        $this->postJson('/api/assistant/messages', ['content' => 'hello'])->assertCreated();

        // The fixture echoes the prompt, example block included — and the example
        // uses id 0, which is refused. So the thread is at least the question and
        // the answer; if the echo produced an action turn, it is a refused one.
        $this->getJson('/api/assistant/messages')
            ->assertOk()
            ->assertJsonPath('meta.enabled', true)
            ->assertJsonPath('data.0.content', 'hello');

        $this->deleteJson('/api/assistant/messages')->assertOk();

        $this->getJson('/api/assistant/messages')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_one_member_does_not_read_another_members_conversation(): void
    {
        $this->useFakeAgent();

        $workspace = Workspace::factory()->create();
        $first = $this->member($workspace);
        $second = $this->member($workspace);

        Sanctum::actingAs($first);
        $this->postJson('/api/assistant/messages', ['content' => 'private question'])->assertCreated();

        Sanctum::actingAs($second);
        $this->getJson('/api/assistant/messages')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_the_instance_can_point_the_assistant_at_an_http_agent(): void
    {
        // The container case: no binary, an endpoint instead. Nothing about the
        // Assistant changes — only where the agent is reached.
        config([
            'workless.agent.enabled' => true,
            'workless.agent.provider' => 'openai-compatible',
            'workless.agent.base_url' => 'http://agent.test/v1',
            'workless.assistant.enabled' => true,
        ]);

        Http::fake([
            'agent.test/*' => Http::response(['choices' => [['message' => ['content' => 'answer over http']]]]),
        ]);

        $workspace = Workspace::factory()->create(['name' => 'Ops']);
        $user = $this->member($workspace);
        Sanctum::actingAs($user);

        Workflow::factory()->create([
            'workspace_id' => $workspace->id,
            'name' => 'Nightly report',
            'status' => 'active',
        ]);

        $response = $this->postJson('/api/assistant/messages', ['content' => 'where is it?'])->assertCreated();

        $this->assertSame('answer over http', $response->json('data.1.content'));
        $this->assertSame('http', $response->json('data.1.transport'));

        Http::assertSent(function ($request) {
            return $request->url() === 'http://agent.test/v1/chat/completions'
                && str_contains($request['messages'][0]['content'], 'Nightly report')
                && str_contains($request['messages'][0]['content'], 'Ops');
        });
    }

    public function test_an_empty_message_is_rejected(): void
    {
        $this->useFakeAgent();

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->postJson('/api/assistant/messages', ['content' => ''])
            ->assertStatus(422)
            ->assertJsonValidationErrors('content');
    }

    public function test_an_answer_records_what_it_cost_and_the_workspace_totals_it(): void
    {
        // The provider reports usage and the Assistant used to drop it: a
        // question had a duration and a transport, never a price.
        config([
            'workless.agent.enabled' => false,
            'workless.assistant.enabled' => true,
            'workless.http.allow_private' => true,
        ]);

        Http::fake([
            'api.anthropic.com/*' => Http::response([
                'model' => 'claude-sonnet-4-5',
                'content' => [['type' => 'text', 'text' => 'Deux workflows sont actifs.']],
                'usage' => ['input_tokens' => 120, 'output_tokens' => 30],
            ]),
        ]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-key', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk();

        $this->postJson('/api/assistant/messages', ['content' => 'combien de workflows ?'])
            ->assertCreated()
            ->assertJsonPath('data.1.tokens_in', 120)
            ->assertJsonPath('data.1.tokens_out', 30);

        $this->getJson('/api/assistant/messages')
            ->assertOk()
            ->assertJsonPath('meta.usage.tokens_in', 120)
            ->assertJsonPath('meta.usage.tokens_out', 30)
            ->assertJsonPath('meta.usage.measured', 1);
    }

    public function test_an_agent_answer_reports_no_usage_instead_of_zero(): void
    {
        // An agent CLI does not report tokens. NULL means "not measured", which is
        // not the same as a free question — and the total must not count it.
        $this->useFakeAgent();

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->postJson('/api/assistant/messages', ['content' => 'bonjour'])
            ->assertCreated()
            ->assertJsonPath('data.1.tokens_in', null)
            ->assertJsonPath('data.1.tokens_out', null);

        $this->getJson('/api/assistant/messages')
            ->assertOk()
            ->assertJsonPath('meta.usage.measured', 0)
            ->assertJsonPath('meta.usage.tokens_in', 0);
    }

    public function test_the_stream_endpoint_sends_deltas_and_then_the_stored_exchange(): void
    {
        config([
            'workless.agent.enabled' => false,
            'workless.assistant.enabled' => true,
            'workless.http.allow_private' => true,
        ]);

        $sse = "event: message_start\n"
            ."data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":10}}}\n\n"
            ."event: content_block_delta\n"
            ."data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"Deux\"}}\n\n"
            ."event: content_block_delta\n"
            ."data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\" workflows.\"}}\n\n"
            ."event: message_delta\n"
            ."data: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":5}}\n\n";

        Http::fake(['api.anthropic.com/*' => Http::response($sse)]);

        $workspace = Workspace::factory()->create();
        Sanctum::actingAs($this->member($workspace));

        $this->putJson('/api/assistant/settings', [
            'backend' => 'api',
            'api' => ['provider' => 'anthropic', 'api_key' => 'sk-ant-key', 'model' => 'claude-sonnet-4-5'],
        ])->assertOk();

        $response = $this->postJson('/api/assistant/messages/stream', ['content' => 'combien ?']);

        $response->assertOk();
        $this->assertStringContainsString('text/event-stream', (string) $response->headers->get('Content-Type'));

        $body = $response->streamedContent();

        $this->assertStringContainsString("event: delta\n", $body);
        $this->assertStringContainsString('"text":"Deux"', $body);
        $this->assertStringContainsString("event: done\n", $body);
        $this->assertStringContainsString('Deux workflows.', $body);

        // The exchange is stored exactly like the plain POST stores it.
        $this->getJson('/api/assistant/messages')
            ->assertOk()
            ->assertJsonPath('data.1.role', 'assistant')
            ->assertJsonPath('data.1.content', 'Deux workflows.');
    }
}
