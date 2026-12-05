<?php

namespace App\Services\Integrations;

use App\Models\Integration;

/**
 * Fills a step configuration from the workspace integrations.
 *
 * The integrations page used to be inert: the `integrations` table was written
 * by its controller and read by nobody, so a user "connected" Slack and every
 * Slack step still asked for the webhook URL by hand. The runner service now
 * merges the stored credentials under the step config — whatever the step sets
 * explicitly still wins, an empty field falls back to the integration.
 *
 * Credentials are decrypted on read only (see Integration::config()) and are
 * never written back into the step or into an execution payload.
 */
final class IntegrationResolver
{
    /**
     * Step type to integration type, when the name is not obvious.
     * An `integration` key in the step config always takes precedence, so
     * `http_request` can use any connected credential by naming it.
     */
    private const STEP_TYPES = [
        'slack_message' => 'slack',
        'discord_message' => 'discord',
        'telegram_message' => 'telegram',
        'email' => 'smtp',
        'email_send' => 'smtp',
        'mail_list' => 'imap',
        'mail_fetch' => 'imap',
    ];

    /**
     * Connect-time schemas: which keys each integration type requires and
     * accepts. Anything else is rejected, so a typo never reads as connected.
     */
    private const SCHEMAS = [
        'slack' => ['required' => ['webhook_url'], 'allowed' => ['webhook_url']],
        'discord' => ['required' => ['webhook_url'], 'allowed' => ['webhook_url']],
        'telegram' => ['required' => ['bot_token', 'chat_id'], 'allowed' => ['bot_token', 'chat_id']],
        'smtp' => ['required' => ['host'], 'allowed' => ['host', 'port', 'username', 'password', 'encryption', 'from_address', 'from_name']],
        // Same app password as smtp, read side: one credential per workspace.
        'imap' => ['required' => ['host', 'username', 'password'], 'allowed' => ['host', 'port', 'username', 'password', 'encryption', 'validate_cert']],
        'openai' => ['required' => ['api_key'], 'allowed' => ['api_key']],
        'anthropic' => ['required' => ['api_key'], 'allowed' => ['api_key']],
    ];

    /** @var array<string, array<string, mixed>> */
    private array $cache = [];

    /**
     * @param  array<string, mixed>  $config
     * @return array<string, mixed>
     */
    public function apply(string $stepType, array $config, ?int $workspaceId): array
    {
        if ($workspaceId === null) {
            return $config;
        }

        $type = $config['integration'] ?? self::STEP_TYPES[$stepType] ?? null;

        // An AI step names its provider: a connected `openai` or `anthropic`
        // integration supplies the key the step would otherwise ask for.
        if ($stepType === 'ai') {
            $type = $type ?? ($config['provider'] ?? 'openai');
        }

        if (! is_string($type) || $type === '') {
            return $config;
        }

        $credentials = $this->for($workspaceId, $type);

        if ($credentials === []) {
            return $config;
        }

        foreach ($credentials as $key => $value) {
            if (in_array($key, ['headers', 'token'], true)) {
                continue;
            }

            $current = $config[$key] ?? null;

            if ($current === null || $current === '') {
                $config[$key] = $value;
            }
        }

        // `token` becomes a bearer header only when the step set none itself.
        $token = (string) ($credentials['token'] ?? $credentials['api_key'] ?? '');

        if ($token !== '' && empty($config['headers']['Authorization'])) {
            $config['headers'] = is_array($config['headers'] ?? null) ? $config['headers'] : [];
            $config['headers']['Authorization'] = 'Bearer '.$token;
        }

        foreach ((array) ($credentials['headers'] ?? []) as $header => $value) {
            if (empty($config['headers'][$header])) {
                $config['headers'][$header] = $value;
            }
        }

        // Not a credential: lets the step result show where the config came from.
        $config['_integration'] = $type;

        return $config;
    }

    /**
     * Step types that consume a given integration type via the static mapping.
     * An empty list means nothing reads it (e.g. a row saved under a name no
     * runner consumes) — surfaced by the integrations endpoint.
     *
     * @return list<string>
     */
    public function stepTypesFor(string $integrationType): array
    {
        return array_keys(array_filter(self::STEP_TYPES, fn (string $type): bool => $type === $integrationType));
    }

    /**
     * @return array{required: list<string>, allowed: list<string>}|null
     */
    public function schemaFor(string $type): ?array
    {
        return self::SCHEMAS[$type] ?? null;
    }

    /**
     * @return array<string, mixed>
     */
    public function for(int $workspaceId, string $type): array
    {
        $key = $workspaceId.':'.$type;

        if (! array_key_exists($key, $this->cache)) {
            $integration = Integration::query()
                ->where('workspace_id', $workspaceId)
                ->where('type', $type)
                ->first();

            $this->cache[$key] = $integration?->config ?? [];
        }

        return $this->cache[$key];
    }
}
