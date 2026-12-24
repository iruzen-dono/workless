<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AssistantSetting;
use App\Services\AssistantService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * How a workspace's Assistant is powered.
 *
 * Three answers: the instance's env configuration (`env`, the default), an
 * agent the workspace picked (Hermes or Claude Code CLI, or an HTTP bridge), or
 * a provider key inserted here (Claude, GPT, Gemini, custom).
 *
 * Keys are write-only: the API answers `has_api_key` and never echoes one. An
 * empty secret field on save keeps the stored one, so editing the model does
 * not require pasting the key again.
 */
class AssistantSettingsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');
        $setting = AssistantSetting::query()->where('workspace_id', $workspace->id)->first();

        return response()->json(['data' => $this->payload($setting)]);
    }

    public function update(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validated = $request->validate($this->rules());

        $setting = AssistantSetting::query()->where('workspace_id', $workspace->id)->first();
        $existing = $this->configOf($setting);
        ['config' => $config, 'cleared' => $cleared] = $this->merged($validated, $existing);

        $setting = AssistantSetting::updateOrCreate(
            ['workspace_id' => $workspace->id],
            ['backend' => $validated['backend'], 'config' => $config],
        );

        return response()->json([
            'message' => 'Assistant settings saved.',
            'data' => $this->payload($setting),
            // What this save dropped, so the panel can say it instead of
            // leaving the admin to discover a key that quietly vanished.
            'cleared' => $cleared,
        ]);
    }

    /**
     * Try the engine the form describes, without saving it.
     *
     * The payload is the one update() takes, and the blank-secret rule is the
     * same: an empty key field means "the stored key". One short prompt goes
     * through the exact transport the Assistant would use, and the answer is
     * its round trip, its reply, or its own refusal — so the panel can say
     * "ça répond" before an admin saves a config that would only fail on the
     * next real question.
     */
    public function test(Request $request, AssistantService $assistant): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $validated = $request->validate($this->rules());

        $setting = AssistantSetting::query()->where('workspace_id', $workspace->id)->first();
        $existing = $this->configOf($setting);
        ['config' => $config] = $this->merged($validated, $existing);

        $backend = match ($validated['backend']) {
            'agent' => ['type' => 'agent', 'agent' => $config['agent'] ?? []],
            'api' => ['type' => 'api', 'api' => $config['api'] ?? []],
            default => ['type' => 'env'],
        };

        return response()->json(['data' => $assistant->probe($backend)]);
    }

    /**
     * The validation both the save and the test share.
     *
     * @return array<string, mixed>
     */
    private function rules(): array
    {
        return [
            'backend' => ['required', Rule::in(['env', 'agent', 'api'])],

            'agent' => ['array'],
            'agent.kind' => ['required_if:backend,agent', Rule::in(['hermes', 'claude_code', 'http'])],
            'agent.binary' => ['nullable', 'string', 'max:255'],
            'agent.base_url' => ['nullable', 'string', 'max:500', 'required_if:agent.kind,http'],
            'agent.api_key' => ['nullable', 'string', 'max:500'],
            'agent.model' => ['nullable', 'string', 'max:200'],

            'api' => ['array'],
            'api.provider' => ['required_if:backend,api', Rule::in(['anthropic', 'openai', 'gemini', 'custom'])],
            'api.api_key' => ['nullable', 'string', 'max:500'],
            'api.model' => ['nullable', 'string', 'max:200'],
            'api.base_url' => ['nullable', 'string', 'max:500', 'required_if:api.provider,custom'],
        ];
    }

    /**
     * The config update() would store for this payload, without storing it.
     *
     * Only the backend being saved keeps a block. A key left behind by the
     * other one is still a secret in the row, and `has_api_key` kept
     * reporting it long after the workspace stopped using provider keys.
     *
     * @param  array<string, mixed>  $validated
     * @param  array<string, mixed>  $existing
     * @return array{config: array<string, mixed>, cleared: list<string>}
     */
    private function merged(array $validated, array $existing): array
    {
        $config = $existing;
        $backend = $validated['backend'];

        $cleared = array_values(array_filter(
            ['agent', 'api'],
            fn (string $key) => $key !== $backend && array_key_exists($key, $config),
        ));

        unset($config['agent'], $config['api']);

        if ($backend === 'agent') {
            $incoming = $validated['agent'] ?? [];
            $previous = $existing['agent'] ?? [];

            $config['agent'] = [
                'kind' => $incoming['kind'],
                'binary' => trim((string) ($incoming['binary'] ?? '')),
                'base_url' => trim((string) ($incoming['base_url'] ?? '')),
                'model' => trim((string) ($incoming['model'] ?? '')),
                'api_key' => $this->secret(
                    $incoming['api_key'] ?? null,
                    $this->sameAgentTransport($previous, $incoming) ? ($previous['api_key'] ?? null) : null,
                ),
            ];
        }

        if ($backend === 'api') {
            $incoming = $validated['api'] ?? [];
            $previous = $existing['api'] ?? [];

            $config['api'] = [
                'provider' => $incoming['provider'],
                'model' => trim((string) ($incoming['model'] ?? '')),
                'base_url' => trim((string) ($incoming['base_url'] ?? '')),
                'api_key' => $this->secret(
                    $incoming['api_key'] ?? null,
                    ($previous['provider'] ?? null) === $incoming['provider'] ? ($previous['api_key'] ?? null) : null,
                ),
            ];
        }

        return ['config' => $config, 'cleared' => $cleared];
    }

    /**
     * Is this the same door the stored key was pasted for?
     *
     * The key belongs to an endpoint, not to the Assistant: a key pasted for a
     * local Hermes binary must not travel to a custom bridge URL, and an
     * Anthropic key must not travel to Google's endpoint because the provider
     * select moved.
     *
     * @param  array<string, mixed>  $previous
     * @param  array<string, mixed>  $incoming
     */
    private function sameAgentTransport(array $previous, array $incoming): bool
    {
        return ($previous['kind'] ?? null) === ($incoming['kind'] ?? null)
            && trim((string) ($previous['base_url'] ?? '')) === trim((string) ($incoming['base_url'] ?? ''));
    }

    /**
     * The stored config as an array.
     *
     * The cast answers `array|string`: a row written by hand (or by a migration)
     * can hold raw JSON, and unsetting a key on a string would be a fatal error
     * rather than a reset.
     *
     * @return array<string, mixed>
     */
    private function configOf(?AssistantSetting $setting): array
    {
        if ($setting === null) {
            return [];
        }

        $config = $setting->config;

        return is_array($config) ? $config : [];
    }

    public function destroy(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        AssistantSetting::query()->where('workspace_id', $workspace->id)->delete();

        return response()->json(['message' => 'Assistant settings cleared.']);
    }

    /**
     * A blank secret field means "keep the stored one": the form never gets
     * the key back, so it cannot send it again.
     */
    private function secret(?string $incoming, ?string $previous): string
    {
        $value = trim((string) $incoming);

        return $value !== '' ? $value : (string) $previous;
    }

    /**
     * The public shape: everything but the secrets, which become booleans.
     */
    private function payload(?AssistantSetting $setting): array
    {
        $config = $setting->config ?? [];
        $agent = $config['agent'] ?? [];
        $api = $config['api'] ?? [];

        return [
            'backend' => $setting->backend ?? 'env',
            'agent' => [
                'kind' => $agent['kind'] ?? 'hermes',
                'binary' => $agent['binary'] ?? '',
                'base_url' => $agent['base_url'] ?? '',
                'model' => $agent['model'] ?? '',
                'has_api_key' => ($agent['api_key'] ?? '') !== '',
            ],
            'api' => [
                'provider' => $api['provider'] ?? 'anthropic',
                'model' => $api['model'] ?? '',
                'base_url' => $api['base_url'] ?? '',
                'has_api_key' => ($api['api_key'] ?? '') !== '',
            ],
            'instance' => [
                'assistant_enabled' => (bool) config('workless.assistant.enabled', false),
                'agent_enabled' => (bool) config('workless.agent.enabled', false),
                'provider' => (string) config('workless.agent.provider', 'hermes'),
            ],
        ];
    }
}
