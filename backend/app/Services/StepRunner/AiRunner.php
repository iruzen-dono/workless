<?php

namespace App\Services\StepRunner;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use App\Support\StepBudget;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;

/**
 * AI/LLM step runner.
 *
 * Supports OpenAI-compatible endpoints (OpenAI, Groq, OpenRouter, vLLM,
 * LM Studio, Ollama's /v1 API...) and Anthropic's Messages API.
 *
 * Credentials are never hard-coded: the step config may carry an api_key,
 * otherwise the provider's environment variable is used.
 */
class AiRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    private const PROVIDERS = [
        'openai' => [
            'endpoint' => 'https://api.openai.com/v1',
            'model' => 'gpt-4o-mini',
            'env_key' => 'OPENAI_API_KEY',
        ],
        'anthropic' => [
            'endpoint' => 'https://api.anthropic.com/v1',
            'model' => 'claude-3-5-haiku-latest',
            'env_key' => 'ANTHROPIC_API_KEY',
        ],
        'ollama' => [
            'endpoint' => 'http://localhost:11434/v1',
            'model' => 'llama3.2',
            'env_key' => null,
        ],
        // Google's OpenAI-compatible endpoint: same /chat/completions dialect,
        // Bearer key. A provider of its own so the Assistant's picker can name it.
        'gemini' => [
            'endpoint' => 'https://generativelanguage.googleapis.com/v1beta/openai',
            'model' => 'gemini-2.5-flash',
            'env_key' => 'GEMINI_API_KEY',
        ],
        // Anything that speaks the OpenAI chat-completions dialect: LM Studio,
        // vLLM, OpenRouter, a gateway in front of your own weights. No default
        // endpoint on purpose — a silent fallback would post your prompt to
        // api.openai.com when you meant your own machine.
        'custom' => [
            'endpoint' => null,
            'model' => null,
            'env_key' => null,
        ],
    ];

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written.
        if ($over = StepBudget::violation('ai', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $promptTemplate = trim((string) ($config['prompt'] ?? ''));

        if ($promptTemplate === '') {
            return [
                'success' => false,
                'error' => 'A prompt is required for the AI step.',
            ];
        }

        $systemTemplate = trim((string) ($config['system'] ?? ''));

        return $this->complete(
            $this->interpolate($promptTemplate, $input),
            $systemTemplate === '' ? null : $this->interpolate($systemTemplate, $input),
            $config,
        );
    }

    /**
     * One completion, the prompt taken verbatim.
     *
     * `run()` interpolates the step's prompt from its input first. The Assistant
     * builds its own prompt from workspace data (workflow names, errors) and
     * calls this directly — a name that happens to read `{{something}}` must not
     * be rewritten.
     *
     * @param  array<string, mixed>  $config  provider, model, api_key, base_url, temperature, max_tokens, timeout
     * @return array<string, mixed>
     */
    public function complete(string $prompt, ?string $system, array $config): array
    {
        $resolved = $this->resolve($config);

        if (isset($resolved['error'])) {
            return ['success' => false, 'error' => $resolved['error']];
        }

        $provider = (string) $resolved['provider'];
        $baseUrl = (string) $resolved['baseUrl'];
        $apiKey = (string) $resolved['apiKey'];
        $model = (string) $resolved['model'];
        $temperature = $resolved['temperature'];
        $maxTokens = $resolved['maxTokens'];
        $timeout = (int) $resolved['timeout'];

        try {
            return $provider === 'anthropic'
                ? $this->callAnthropic($baseUrl, $apiKey, $model, $prompt, $system, $temperature, $maxTokens, $timeout)
                : $this->callOpenAiCompatible($provider, $baseUrl, $apiKey, $model, $prompt, $system, $temperature, $maxTokens, $timeout);
        } catch (ConnectionException $e) {
            $reason = ConnectionFailure::summary($e);

            Log::warning('AiRunner: connection failed', [
                'provider' => $provider,
                'base_url' => $baseUrl,
                'error' => $reason,
            ]);

            return [
                'success' => false,
                'error' => "Could not reach {$provider} at {$baseUrl}: {$reason}",
            ];
        } catch (\Throwable $e) {
            Log::error('AiRunner: unexpected failure', [
                'provider' => $provider,
                'error' => $e->getMessage(),
            ]);

            return [
                'success' => false,
                'error' => 'AI step failed: '.$e->getMessage(),
            ];
        }
    }

    /**
     * Provider, model, key, endpoint and the three budgets — everything both the
     * plain call and the streaming one need, validated in one place so the two
     * cannot drift apart on which provider is allowed where.
     *
     * @param  array<string, mixed>  $config
     * @return array<string, mixed> either `['error' => '…']`, or the resolved values
     */
    private function resolve(array $config): array
    {
        $provider = strtolower(trim((string) ($config['provider'] ?? 'openai')));

        if (! isset(self::PROVIDERS[$provider])) {
            return ['error' => "Unsupported AI provider '{$provider}'. Supported providers: "
                .implode(', ', array_keys(self::PROVIDERS)).'.'];
        }

        $settings = self::PROVIDERS[$provider];
        $model = trim((string) ($config['model'] ?? '')) ?: $settings['model'];

        if ($provider === 'custom' && ($model === null || $model === '')) {
            return ['error' => 'A custom provider needs a model name: it is whatever your server exposes (llama3.2, qwen2.5:14b, …).'];
        }

        $apiKey = trim((string) ($config['api_key'] ?? ''));
        if ($apiKey === '' && $settings['env_key'] !== null) {
            $apiKey = trim((string) config('services.'.$provider.'.key', env($settings['env_key'], '')));
        }

        if ($settings['env_key'] !== null && $apiKey === '') {
            return ['error' => "Missing API key for '{$provider}'. Set it on the step or define {$settings['env_key']} in the backend environment."];
        }

        $configuredBaseUrl = rtrim(trim((string) ($config['base_url'] ?? '')), '/');

        if ($provider === 'custom' && $configuredBaseUrl === '') {
            return ['error' => 'A custom provider needs a base_url, e.g. http://host.docker.internal:1234/v1 (LM Studio) or https://openrouter.ai/api/v1.'];
        }

        $baseUrl = $configuredBaseUrl !== '' ? $configuredBaseUrl : rtrim((string) $settings['endpoint'], '/');

        if ($provider === 'ollama' && ! str_ends_with($baseUrl, '/v1')) {
            $baseUrl .= '/v1';
        }

        // The endpoint is a member's field: without this, `ai` is the request
        // forgery primitive every other outbound step already refuses to be.
        if ($refusal = HttpTargetGuard::hostRefusal((string) parse_url($baseUrl, PHP_URL_HOST), 'base_url')) {
            return ['error' => $refusal];
        }

        return [
            'provider' => $provider,
            'model' => (string) $model,
            'apiKey' => $apiKey,
            'baseUrl' => $baseUrl,
            'temperature' => isset($config['temperature']) && is_numeric($config['temperature'])
                ? (float) $config['temperature']
                : null,
            'maxTokens' => isset($config['max_tokens']) && is_numeric($config['max_tokens'])
                ? (int) $config['max_tokens']
                : null,
            'timeout' => isset($config['timeout']) && is_numeric($config['timeout'])
                ? max(1, (int) $config['timeout'])
                : 180,
        ];
    }

    /**
     * Same call as complete(), but the provider's chunks reach $onDelta as they
     * arrive.
     *
     * A reply that takes 25 s used to be a frozen screen; with this the answer
     * grows while the model writes it. The return shape is complete()'s, so a
     * caller that does not care about the deltas sees no difference.
     *
     * @param  array<string, mixed>  $config
     * @param  callable(string): void  $onDelta
     * @return array<string, mixed>
     */
    public function stream(string $prompt, ?string $system, array $config, callable $onDelta): array
    {
        $resolved = $this->resolve($config);

        if (isset($resolved['error'])) {
            return ['success' => false, 'error' => $resolved['error']];
        }

        $provider = (string) $resolved['provider'];
        $baseUrl = (string) $resolved['baseUrl'];
        $apiKey = (string) $resolved['apiKey'];
        $model = (string) $resolved['model'];
        $temperature = $resolved['temperature'];
        $maxTokens = $resolved['maxTokens'];
        $timeout = (int) $resolved['timeout'];

        try {
            return $provider === 'anthropic'
                ? $this->streamAnthropic($baseUrl, $apiKey, $model, $prompt, $system, $temperature, $maxTokens, $timeout, $onDelta)
                : $this->streamOpenAiCompatible($provider, $baseUrl, $apiKey, $model, $prompt, $system, $temperature, $maxTokens, $timeout, $onDelta);
        } catch (ConnectionException $e) {
            $reason = ConnectionFailure::summary($e);

            Log::warning('AiRunner: streaming connection failed', [
                'provider' => $provider,
                'base_url' => $baseUrl,
                'error' => $reason,
            ]);

            return ['success' => false, 'error' => "Could not reach {$provider} at {$baseUrl}: {$reason}"];
        } catch (\Throwable $e) {
            Log::error('AiRunner: streaming failed', [
                'provider' => $provider,
                'error' => $e->getMessage(),
            ]);

            return ['success' => false, 'error' => 'AI step failed: '.$e->getMessage()];
        }
    }

    /**
     * Walk a server-sent-events body, decoding each `data:` line as JSON.
     *
     * Guzzle hands the body back as a stream: chunks arrive as the provider
     * writes them, and a line can be split across two reads — hence the buffer.
     *
     * @param  callable(array<string, mixed>): (bool|void)  $onEvent  return false to stop early
     */
    private function readEventStream(Response $response, callable $onEvent): void
    {
        $body = $response->toPsrResponse()->getBody();
        $buffer = '';

        while (! $body->eof()) {
            $buffer .= $body->read(8192);

            while (($newline = strpos($buffer, "\n")) !== false) {
                $line = trim(substr($buffer, 0, $newline));
                $buffer = substr($buffer, $newline + 1);

                if (! str_starts_with($line, 'data:')) {
                    continue;
                }

                $json = trim(substr($line, 5));

                if ($json === '[DONE]') {
                    return;
                }

                $event = json_decode($json, true);

                if (is_array($event) && $onEvent($event) === false) {
                    return;
                }
            }
        }
    }

    /**
     * @param  callable(string): void  $onDelta
     * @return array<string, mixed>
     */
    private function streamOpenAiCompatible(
        string $provider,
        string $baseUrl,
        string $apiKey,
        string $model,
        string $prompt,
        ?string $system,
        ?float $temperature,
        ?int $maxTokens,
        int $timeout,
        callable $onDelta
    ): array {
        $messages = [];
        if ($system !== null) {
            $messages[] = ['role' => 'system', 'content' => $system];
        }
        $messages[] = ['role' => 'user', 'content' => $prompt];

        $payload = [
            'model' => $model,
            'messages' => $messages,
            'stream' => true,
            // Without this an OpenAI-compatible provider emits no usage chunk at
            // all: the answer was stored as a *measured* 0 token instead of "not
            // measured", and the 0.20.0 changelog promises the opposite.
            'stream_options' => ['include_usage' => true],
        ];
        if ($temperature !== null) {
            $payload['temperature'] = $temperature;
        }
        if ($maxTokens !== null) {
            $payload['max_tokens'] = $maxTokens;
        }

        $request = Outbound::client($timeout)->acceptJson()->asJson();
        if ($apiKey !== '') {
            $request = $request->withToken($apiKey);
        }

        $response = $request->withOptions(['stream' => true])->post($baseUrl.'/chat/completions', $payload);

        if (! $response->successful()) {
            return $this->httpFailure($provider, $response);
        }

        $text = '';
        $usage = [];

        $this->readEventStream($response, function (array $chunk) use (&$text, &$usage, $onDelta): void {
            $delta = $chunk['choices'][0]['delta']['content'] ?? null;

            if (is_string($delta) && $delta !== '') {
                $text .= $delta;
                $onDelta($delta);
            }

            if (isset($chunk['usage']) && is_array($chunk['usage'])) {
                $usage = $chunk['usage'];
            }
        });

        if ($text === '') {
            return [
                'success' => false,
                'error' => "Unexpected response from {$provider}: no message content returned.",
                'status' => $response->status(),
            ];
        }

        return [
            'success' => true,
            'data' => [
                'provider' => $provider,
                'model' => $model,
                'response' => $text,
                // No usage chunk means "not measured", never a zero: the caller
                // stores NULL and the workspace total does not count it.
                'usage' => $usage === [] ? null : [
                    'prompt_tokens' => (int) ($usage['prompt_tokens'] ?? 0),
                    'completion_tokens' => (int) ($usage['completion_tokens'] ?? 0),
                    'total_tokens' => (int) ($usage['total_tokens'] ?? 0),
                ],
            ],
            'message' => "AI step completed with {$provider} ({$model}).",
        ];
    }

    /**
     * @param  callable(string): void  $onDelta
     * @return array<string, mixed>
     */
    private function streamAnthropic(
        string $baseUrl,
        string $apiKey,
        string $model,
        string $prompt,
        ?string $system,
        ?float $temperature,
        ?int $maxTokens,
        int $timeout,
        callable $onDelta
    ): array {
        $payload = [
            'model' => $model,
            'max_tokens' => $maxTokens ?? 1024,
            'messages' => [['role' => 'user', 'content' => $prompt]],
            'stream' => true,
        ];
        if ($system !== null) {
            $payload['system'] = $system;
        }
        if ($temperature !== null) {
            $payload['temperature'] = $temperature;
        }

        $response = Outbound::client($timeout)->withHeaders([
            'x-api-key' => $apiKey,
            'anthropic-version' => '2023-06-01',
        ])->acceptJson()->asJson()->withOptions(['stream' => true])->post($baseUrl.'/messages', $payload);

        if (! $response->successful()) {
            return $this->httpFailure('anthropic', $response);
        }

        $text = '';
        $inputTokens = 0;
        $outputTokens = 0;

        $this->readEventStream($response, function (array $event) use (&$text, &$inputTokens, &$outputTokens, $onDelta): void {
            $type = $event['type'] ?? null;

            if ($type === 'content_block_delta') {
                $delta = $event['delta']['text'] ?? null;

                if (is_string($delta) && $delta !== '') {
                    $text .= $delta;
                    $onDelta($delta);
                }
            }

            if ($type === 'message_start') {
                $inputTokens = (int) ($event['message']['usage']['input_tokens'] ?? 0);
            }

            if ($type === 'message_delta') {
                $outputTokens = (int) ($event['usage']['output_tokens'] ?? $outputTokens);
            }
        });

        if ($text === '') {
            return [
                'success' => false,
                'error' => 'Unexpected response from anthropic: no text content returned.',
                'status' => $response->status(),
            ];
        }

        return [
            'success' => true,
            'data' => [
                'provider' => 'anthropic',
                'model' => $model,
                'response' => $text,
                'usage' => [
                    'prompt_tokens' => $inputTokens,
                    'completion_tokens' => $outputTokens,
                    'total_tokens' => $inputTokens + $outputTokens,
                ],
            ],
            'message' => "AI step completed with anthropic ({$model}).",
        ];
    }

    private function callOpenAiCompatible(
        string $provider,
        string $baseUrl,
        string $apiKey,
        string $model,
        string $prompt,
        ?string $system,
        ?float $temperature,
        ?int $maxTokens,
        int $timeout
    ): array {
        $messages = [];
        if ($system !== null) {
            $messages[] = ['role' => 'system', 'content' => $system];
        }
        $messages[] = ['role' => 'user', 'content' => $prompt];

        $payload = [
            'model' => $model,
            'messages' => $messages,
        ];
        if ($temperature !== null) {
            $payload['temperature'] = $temperature;
        }
        if ($maxTokens !== null) {
            $payload['max_tokens'] = $maxTokens;
        }

        $request = Outbound::client($timeout)->acceptJson()->asJson();
        if ($apiKey !== '') {
            $request = $request->withToken($apiKey);
        }

        $response = $request->post($baseUrl.'/chat/completions', $payload);

        if (! $response->successful()) {
            return $this->httpFailure($provider, $response);
        }

        $data = $response->json();
        $text = $data['choices'][0]['message']['content'] ?? null;

        if (! is_string($text)) {
            return [
                'success' => false,
                'error' => "Unexpected response from {$provider}: no message content returned.",
                'status' => $response->status(),
            ];
        }

        $usage = $data['usage'] ?? [];

        return [
            'success' => true,
            'data' => [
                'provider' => $provider,
                'model' => $data['model'] ?? $model,
                'response' => $text,
                'usage' => [
                    'prompt_tokens' => (int) ($usage['prompt_tokens'] ?? 0),
                    'completion_tokens' => (int) ($usage['completion_tokens'] ?? 0),
                    'total_tokens' => (int) ($usage['total_tokens'] ?? 0),
                ],
            ],
            'message' => "AI step completed with {$provider} ({$model}).",
        ];
    }

    private function callAnthropic(
        string $baseUrl,
        string $apiKey,
        string $model,
        string $prompt,
        ?string $system,
        ?float $temperature,
        ?int $maxTokens,
        int $timeout
    ): array {
        $payload = [
            'model' => $model,
            'max_tokens' => $maxTokens ?? 1024,
            'messages' => [
                ['role' => 'user', 'content' => $prompt],
            ],
        ];
        if ($system !== null) {
            $payload['system'] = $system;
        }
        if ($temperature !== null) {
            $payload['temperature'] = $temperature;
        }

        $response = Outbound::client($timeout)->withHeaders([
            'x-api-key' => $apiKey,
            'anthropic-version' => '2023-06-01',
        ])->acceptJson()->asJson()->post($baseUrl.'/messages', $payload);

        if (! $response->successful()) {
            return $this->httpFailure('anthropic', $response);
        }

        $data = $response->json();
        $text = '';

        foreach ($data['content'] ?? [] as $block) {
            if (($block['type'] ?? null) === 'text' && isset($block['text'])) {
                $text .= ($text === '' ? '' : "\n").$block['text'];
            }
        }

        if ($text === '') {
            return [
                'success' => false,
                'error' => 'Unexpected response from anthropic: no text content returned.',
                'status' => $response->status(),
            ];
        }

        $usage = $data['usage'] ?? [];
        $inputTokens = (int) ($usage['input_tokens'] ?? 0);
        $outputTokens = (int) ($usage['output_tokens'] ?? 0);

        return [
            'success' => true,
            'data' => [
                'provider' => 'anthropic',
                'model' => $data['model'] ?? $model,
                'response' => $text,
                'usage' => [
                    'prompt_tokens' => $inputTokens,
                    'completion_tokens' => $outputTokens,
                    'total_tokens' => $inputTokens + $outputTokens,
                ],
            ],
            'message' => "AI step completed with anthropic ({$model}).",
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            [
                'key' => 'provider',
                'label' => 'Provider',
                'type' => 'select',
                'default' => 'openai',
                'options' => [
                    ['value' => 'openai', 'label' => 'OpenAI — api.openai.com'],
                    ['value' => 'anthropic', 'label' => 'Anthropic — api.anthropic.com'],
                    ['value' => 'gemini', 'label' => 'Google Gemini — OpenAI-compatible endpoint'],
                    ['value' => 'ollama', 'label' => 'Ollama — local, no key'],
                    ['value' => 'custom', 'label' => 'Custom — any OpenAI-compatible endpoint'],
                ],
                'help' => '`custom` is the one to pick for a model you host: LM Studio, vLLM, llama.cpp server, Ollama on another machine, or a gateway. It speaks /chat/completions.',
            ],
            [
                'key' => 'base_url',
                'label' => 'Base URL',
                'type' => 'text',
                'placeholder' => 'http://127.0.0.1:1234/v1',
                'help' => 'Required for `custom`. Ollama defaults to http://localhost:11434/v1; leave empty elsewhere to use the provider default.',
            ],
            [
                'key' => 'model',
                'label' => 'Model',
                'type' => 'text',
                'placeholder' => '(provider default)',
                'help' => 'The exact name the endpoint expects, for example `qwen3:8b` or `deepseek-v4.1`.',
            ],
            [
                'key' => 'api_key',
                'label' => 'API key',
                'type' => 'password',
                'help' => 'Optional for `custom` and `ollama`. Otherwise set OPENAI_API_KEY / ANTHROPIC_API_KEY in the backend environment.',
            ],
            [
                'key' => 'prompt',
                'label' => 'Prompt',
                'type' => 'textarea',
                'required' => true,
                'placeholder' => "Résume ce texte en 5 puces :\n{{input}}",
                'help' => '`{{input}}` inserts the text the previous step produced; `{{response}}` the previous AI reply.',
            ],
            ['key' => 'system', 'label' => 'System prompt', 'type' => 'textarea'],
            ['key' => 'temperature', 'label' => 'Temperature', 'type' => 'number', 'default' => 0.7],
            ['key' => 'max_tokens', 'label' => 'Max tokens', 'type' => 'number', 'default' => 1024],
            ['key' => 'timeout', 'label' => 'Timeout (s)', 'type' => 'number', 'default' => 180],
        ];
    }

    private function httpFailure(string $provider, Response $response): array
    {
        $body = mb_substr($response->body(), 0, 500);

        Log::warning('AiRunner: provider returned an error', [
            'provider' => $provider,
            'status' => $response->status(),
            'body' => $body,
        ]);

        return [
            'success' => false,
            'status' => $response->status(),
            'error' => "{$provider} returned HTTP {$response->status()}: {$body}",
        ];
    }
}
