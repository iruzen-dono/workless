<?php

namespace Tests\Unit;

use App\Services\StepRunner\AiRunner;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AiRunnerTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // Never let a real environment variable satisfy the "missing key" case.
        config([
            'services.openai.key' => null,
            'services.anthropic.key' => null,
        ]);
    }

    public function test_openai_compatible_success_returns_text_and_usage(): void
    {
        Http::fake([
            'api.openai.com/v1/chat/completions' => Http::response([
                'model' => 'gpt-4o-mini',
                'choices' => [
                    ['message' => ['role' => 'assistant', 'content' => 'Billing is overdue.']],
                ],
                'usage' => ['prompt_tokens' => 21, 'completion_tokens' => 7, 'total_tokens' => 28],
            ]),
        ]);

        $result = (new AiRunner)->run(
            ['topic' => 'billing'],
            [
                'provider' => 'openai',
                'prompt' => 'Summarize {{topic}} for {{customer.name}}.',
                'system' => 'Be terse.',
                'api_key' => 'sk-test',
                'temperature' => 0.2,
                'max_tokens' => 100,
            ]
        );

        $this->assertTrue($result['success']);
        $this->assertSame('Billing is overdue.', $result['data']['response']);
        $this->assertSame('gpt-4o-mini', $result['data']['model']);
        $this->assertSame(
            ['prompt_tokens' => 21, 'completion_tokens' => 7, 'total_tokens' => 28],
            $result['data']['usage']
        );

        Http::assertSent(function (Request $request) {
            $payload = $request->data();

            return $request->url() === 'https://api.openai.com/v1/chat/completions'
                && $request->hasHeader('Authorization', 'Bearer sk-test')
                && $payload['model'] === 'gpt-4o-mini'
                && $payload['messages'][0] === ['role' => 'system', 'content' => 'Be terse.']
                && $payload['messages'][1] === ['role' => 'user', 'content' => 'Summarize billing for .']
                && $payload['temperature'] === 0.2
                && $payload['max_tokens'] === 100;
        });
    }

    public function test_prompt_is_required(): void
    {
        Http::fake();

        $result = (new AiRunner)->run([], ['provider' => 'openai', 'api_key' => 'sk-test']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('prompt is required', $result['error']);
        Http::assertNothingSent();
    }

    public function test_missing_api_key_is_reported_before_any_request(): void
    {
        Http::fake();

        $result = (new AiRunner)->run([], ['provider' => 'openai', 'prompt' => 'Hello']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('Missing API key', $result['error']);
        $this->assertStringContainsString('OPENAI_API_KEY', $result['error']);
        Http::assertNothingSent();
    }

    public function test_api_key_can_come_from_config(): void
    {
        config(['services.openai.key' => 'sk-from-config']);
        Http::fake([
            'api.openai.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        $result = (new AiRunner)->run([], ['provider' => 'openai', 'prompt' => 'Hello']);

        $this->assertTrue($result['success']);
        Http::assertSent(fn (Request $request) => $request->hasHeader('Authorization', 'Bearer sk-from-config'));
    }

    public function test_anthropic_messages_api(): void
    {
        Http::fake([
            'api.anthropic.com/v1/messages' => Http::response([
                'model' => 'claude-3-5-haiku-latest',
                'content' => [
                    ['type' => 'text', 'text' => 'First paragraph.'],
                    ['type' => 'text', 'text' => 'Second paragraph.'],
                ],
                'usage' => ['input_tokens' => 12, 'output_tokens' => 30],
            ]),
        ]);

        $result = (new AiRunner)->run(
            ['name' => 'Jules'],
            [
                'provider' => 'anthropic',
                'prompt' => 'Hi {{name}}',
                'api_key' => 'sk-ant-test',
            ]
        );

        $this->assertTrue($result['success']);
        $this->assertSame("First paragraph.\nSecond paragraph.", $result['data']['response']);
        $this->assertSame(['prompt_tokens' => 12, 'completion_tokens' => 30, 'total_tokens' => 42], $result['data']['usage']);

        Http::assertSent(function (Request $request) {
            $payload = $request->data();

            return $request->url() === 'https://api.anthropic.com/v1/messages'
                && $request->hasHeader('x-api-key', 'sk-ant-test')
                && $request->hasHeader('anthropic-version', '2023-06-01')
                && $payload['max_tokens'] === 1024
                && $payload['messages'] === [['role' => 'user', 'content' => 'Hi Jules']]
                && ! isset($payload['system']);
        });
    }

    public function test_ollama_needs_no_key_and_normalises_base_url(): void
    {
        // Loopback is the ollama default; the instance opts in to reach its own
        // machine, and the guard lets it through.
        config(['workless.http.allow_private' => true]);

        Http::fake([
            'localhost:11434/v1/chat/completions' => Http::response([
                'model' => 'llama3.2',
                'choices' => [['message' => ['content' => 'local answer']]],
            ]),
        ]);

        $result = (new AiRunner)->run([], [
            'provider' => 'ollama',
            'prompt' => 'Hello',
            'base_url' => 'http://localhost:11434',
        ]);

        $this->assertTrue($result['success']);
        $this->assertSame('local answer', $result['data']['response']);

        Http::assertSent(fn (Request $request) => $request->url() === 'http://localhost:11434/v1/chat/completions'
            && ! $request->hasHeader('Authorization'));
    }

    public function test_a_private_endpoint_is_refused_without_the_opt_in(): void
    {
        Http::fake();

        $result = (new AiRunner)->run([], [
            'provider' => 'custom',
            'base_url' => 'http://127.0.0.1:1234/v1',
            'model' => 'local',
            'prompt' => 'Hello',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);
        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', $result['error']);
        Http::assertNothingSent();
    }

    public function test_provider_error_is_returned_as_failure(): void
    {
        Http::fake([
            'api.openai.com/*' => Http::response(
                ['error' => ['message' => 'Incorrect API key provided']],
                401
            ),
        ]);

        $result = (new AiRunner)->run([], [
            'provider' => 'openai',
            'prompt' => 'Hello',
            'api_key' => 'sk-bad',
        ]);

        $this->assertFalse($result['success']);
        $this->assertSame(401, $result['status']);
        $this->assertStringContainsString('Incorrect API key provided', $result['error']);
    }

    public function test_unexpected_payload_is_handled(): void
    {
        Http::fake([
            'api.openai.com/*' => Http::response(['unexpected' => true]),
        ]);

        $result = (new AiRunner)->run([], [
            'provider' => 'openai',
            'prompt' => 'Hello',
            'api_key' => 'sk-test',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('no message content', $result['error']);
    }

    public function test_connection_failure_is_handled(): void
    {
        // The ollama default is loopback: opt in so the connection is attempted
        // and the failure path is what this test measures.
        config(['workless.http.allow_private' => true]);

        Http::fake(function () {
            throw new ConnectionException('Connection timed out');
        });

        $result = (new AiRunner)->run([], [
            'provider' => 'ollama',
            'prompt' => 'Hello',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('Could not reach ollama', $result['error']);
    }

    public function test_unsupported_provider_is_rejected(): void
    {
        Http::fake();

        $result = (new AiRunner)->run([], ['provider' => 'not-a-provider', 'prompt' => 'Hello']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('Unsupported AI provider', $result['error']);
        Http::assertNothingSent();
    }

    public function test_whole_input_can_be_interpolated(): void
    {
        Http::fake([
            'api.openai.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        (new AiRunner)->run(
            ['order' => ['id' => 42, 'total' => 9.5]],
            [
                'provider' => 'openai',
                'prompt' => 'Data: {{input}}',
                'api_key' => 'sk-test',
            ]
        );

        Http::assertSent(function (Request $request) {
            $content = $request->data()['messages'][0]['content'];

            return str_contains($content, '"id":42') && str_contains($content, '"total":9.5');
        });
    }

    public function test_input_prefers_the_text_key_over_the_json_wrapper(): void
    {
        // A manual run wraps a bare string under `text`, and a webhook body
        // almost always carries one. Sending the model `{"text":"…"}` makes it
        // read a wrapper it never asked for: the prompt gets the sentence.
        Http::fake([
            'api.openai.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        $ticket = 'Le serveur de facturation renvoie des erreurs 500 depuis ce matin.';

        (new AiRunner)->run(
            ['text' => $ticket],
            [
                'provider' => 'openai',
                'prompt' => 'Classe ce ticket :\\n{{input}}',
                'api_key' => 'sk-test',
            ]
        );

        Http::assertSent(function (Request $request) use ($ticket) {
            $content = $request->data()['messages'][0]['content'];

            return str_contains($content, $ticket)
                && ! str_contains($content, '{"text"')
                && ! str_contains($content, '{\\"text\\"');
        });
    }

    public function test_input_keeps_the_structure_once_a_step_produced_data(): void
    {
        // The dispatcher merges every finished step's `data` into the same bag,
        // so `text` is then only the run's leftover input. Rendering it alone
        // would hide the rows the prompt is about.
        Http::fake([
            'api.openai.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        $input = [
            'text' => 'digest',
            'rows' => [['id' => 301, 'status' => 'completed', 'duration_ms' => 2630]],
        ];

        (new AiRunner)->run($input, [
            'provider' => 'openai',
            'prompt' => 'Voici les exécutions : {{input}}',
            'api_key' => 'sk-test',
        ]);

        Http::assertSent(function (Request $request) {
            $content = $request->data()['messages'][0]['content'];

            return str_contains($content, '"duration_ms":2630')
                && str_contains($content, '"text":"digest"');
        });
    }

    public function test_gemini_speaks_the_openai_dialect_on_its_own_endpoint(): void
    {
        config(['workless.http.allow_private' => true]);

        Http::fake([
            'generativelanguage.googleapis.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        $result = (new AiRunner)->run([], [
            'provider' => 'gemini',
            'prompt' => 'Hello',
            'api_key' => 'gm-test',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');

        Http::assertSent(fn (Request $request) => $request->url() === 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
            && $request->hasHeader('Authorization', 'Bearer gm-test')
            && $request->data()['model'] === 'gemini-2.5-flash');
    }

    public function test_complete_sends_the_prompt_verbatim(): void
    {
        Http::fake([
            'api.openai.com/*' => Http::response([
                'choices' => [['message' => ['content' => 'ok']]],
            ]),
        ]);

        // The Assistant's prompt is built from workspace data: a workflow named
        // `{{topic}}` must reach the model untouched, not be interpolated away.
        (new AiRunner)->complete('Name: {{topic}} stays', null, [
            'provider' => 'openai',
            'api_key' => 'sk-test',
        ]);

        Http::assertSent(fn (Request $request) => $request->data()['messages'][0]['content'] === 'Name: {{topic}} stays');
    }

    public function test_stream_hands_the_provider_chunks_to_the_callback(): void
    {
        // A reply that takes 25 s used to be a frozen screen: the deltas must
        // arrive as the provider writes them, not once at the end.
        $sse = "data: {\"choices\":[{\"delta\":{\"content\":\"Bon\"}}]}\n\n"
            ."data: {\"choices\":[{\"delta\":{\"content\":\"jour\"}}]}\n\n"
            ."data: [DONE]\n\n";

        Http::fake(['api.openai.com/*' => Http::response($sse)]);

        $deltas = [];

        $result = (new AiRunner)->stream('salut', null, [
            'provider' => 'openai',
            'api_key' => 'sk-test',
        ], function (string $delta) use (&$deltas): void {
            $deltas[] = $delta;
        });

        $this->assertTrue($result['success']);
        $this->assertSame('Bonjour', $result['data']['response']);
        $this->assertSame(['Bon', 'jour'], $deltas);
    }

    public function test_stream_reads_anthropic_content_block_deltas(): void
    {
        $sse = "event: message_start\n"
            ."data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":12}}}\n\n"
            ."event: content_block_delta\n"
            ."data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"Deux\"}}\n\n"
            ."event: content_block_delta\n"
            ."data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\" workflows\"}}\n\n"
            ."event: message_delta\n"
            ."data: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":7}}\n\n";

        Http::fake(['api.anthropic.com/*' => Http::response($sse)]);

        $deltas = [];

        $result = (new AiRunner)->stream('combien ?', null, [
            'provider' => 'anthropic',
            'api_key' => 'sk-ant',
        ], function (string $delta) use (&$deltas): void {
            $deltas[] = $delta;
        });

        $this->assertTrue($result['success']);
        $this->assertSame('Deux workflows', $result['data']['response']);
        $this->assertSame(['Deux', ' workflows'], $deltas);
        $this->assertSame(12, $result['data']['usage']['prompt_tokens']);
        $this->assertSame(7, $result['data']['usage']['completion_tokens']);
    }

    public function test_stream_refuses_what_complete_would_refuse(): void
    {
        // The two paths share one validation, so the streaming one cannot become
        // the hole through which a missing key or a private host slips by.
        Http::fake();

        $result = (new AiRunner)->stream('salut', null, ['provider' => 'openai', 'api_key' => ''], fn () => null);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('Missing API key', $result['error']);
        Http::assertNothingSent();
    }

    public function test_stream_asks_for_usage_and_reports_null_not_zero_when_none_arrives(): void
    {
        // #212: without stream_options.include_usage the provider emits no usage
        // chunk and the answer was stored as a measured 0 token.
        $sse = "data: {\"choices\":[{\"delta\":{\"content\":\"Bonjour\"}}]}\n\n"
            ."data: [DONE]\n\n";

        Http::fake(['api.openai.com/*' => Http::response($sse)]);

        $result = (new AiRunner)->stream('salut', null, [
            'provider' => 'openai',
            'api_key' => 'sk-test',
        ], fn () => null);

        $this->assertTrue($result['success']);
        $this->assertNull($result['data']['usage']);

        Http::assertSent(fn (Request $request) => ($request->data()['stream_options']['include_usage'] ?? null) === true);
    }

    public function test_stream_keeps_the_usage_chunk_when_the_provider_sends_one(): void
    {
        $sse = "data: {\"choices\":[{\"delta\":{\"content\":\"Bonjour\"}}]}\n\n"
            ."data: {\"choices\":[],\"usage\":{\"prompt_tokens\":7,\"completion_tokens\":3,\"total_tokens\":10}}\n\n"
            ."data: [DONE]\n\n";

        Http::fake(['api.openai.com/*' => Http::response($sse)]);

        $result = (new AiRunner)->stream('salut', null, [
            'provider' => 'openai',
            'api_key' => 'sk-test',
        ], fn () => null);

        $this->assertTrue($result['success']);
        $this->assertSame(7, $result['data']['usage']['prompt_tokens']);
        $this->assertSame(3, $result['data']['usage']['completion_tokens']);
        $this->assertSame(10, $result['data']['usage']['total_tokens']);
    }
}
