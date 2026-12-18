<?php

namespace App\Services\StepRunner;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use App\Support\StepBudget;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;

/**
 * Post a message to a Discord channel through an incoming webhook.
 *
 * No bot token, no OAuth: the user creates a webhook in the channel settings
 * and pastes the URL. `?wait=true` is appended so Discord returns the created
 * message (and a real error status) instead of an empty 204.
 */
class DiscordRunner implements DescribesConfig, HasOutboundEffect, StepRunnerInterface
{
    use InterpolatesInput;

    private const CONTENT_LIMIT = 2000;

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written.
        if ($over = StepBudget::violation('discord_message', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $url = trim((string) ($config['webhook_url'] ?? $config['url'] ?? ''));

        if ($url === '') {
            return ['success' => false, 'error' => 'Discord webhook_url is required.'];
        }

        if (! $this->isValidWebhookUrl($url)) {
            return [
                'success' => false,
                'error' => 'Discord webhook_url must be an https://discord.com/api/webhooks/… URL.',
            ];
        }

        $content = trim($this->interpolate((string) ($config['content'] ?? $config['message'] ?? ''), $input));

        if ($content === '') {
            return ['success' => false, 'error' => 'Discord content is required.'];
        }

        if (mb_strlen($content) > self::CONTENT_LIMIT) {
            $content = mb_substr($content, 0, self::CONTENT_LIMIT - 1).'…';
        }

        $payload = ['content' => $content];

        foreach (['username', 'avatar_url', 'thread_name'] as $key) {
            if (! empty($config[$key])) {
                $payload[$key] = (string) $config[$key];
            }
        }

        if (! empty($config['embeds']) && is_array($config['embeds'])) {
            $payload['embeds'] = $config['embeds'];
        }

        $endpoint = $url.(str_contains($url, '?') ? '&' : '?').'wait=true';
        $timeout = isset($config['timeout']) && is_numeric($config['timeout'])
            ? max(1, (int) $config['timeout'])
            : 15;

        try {
            $response = Outbound::client($timeout)->acceptJson()->asJson()->post($endpoint, $payload);
        } catch (ConnectionException $e) {
            // The webhook URL is the credential: never echo it.
            $reason = ConnectionFailure::summary($e);

            Log::warning('DiscordRunner: connection failed', ['error' => $reason]);

            return ['success' => false, 'error' => 'Could not reach Discord: '.$reason];
        }

        if ($response->failed()) {
            return $this->httpFailure($response);
        }

        $data = $response->json();

        return [
            'success' => true,
            'data' => [
                'channel' => 'discord',
                'message_id' => $data['id'] ?? null,
                'channel_id' => $data['channel_id'] ?? null,
                'content' => $data['content'] ?? $content,
            ],
            'message' => 'Discord message sent.',
        ];
    }

    private function isValidWebhookUrl(string $url): bool
    {
        $parts = parse_url($url);

        if (! is_array($parts) || ($parts['scheme'] ?? '') !== 'https') {
            return false;
        }

        $host = strtolower($parts['host'] ?? '');
        $allowedHosts = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'];

        return in_array($host, $allowedHosts, true)
            && str_starts_with($parts['path'] ?? '', '/api/webhooks/');
    }

    private function httpFailure(Response $response): array
    {
        $body = mb_substr($response->body(), 0, 500);

        Log::warning('DiscordRunner: webhook returned an error', [
            'status' => $response->status(),
            'body' => $body,
        ]);

        return [
            'success' => false,
            'status' => $response->status(),
            'error' => "Discord returned HTTP {$response->status()}: {$body}",
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'webhook_url', 'label' => 'Webhook URL', 'type' => 'text', 'placeholder' => 'https://discord.com/api/webhooks/…', 'help' => 'Le webhook du salon. Un workspace peut le stocker une fois dans Intégrations.'],
            ['key' => 'content', 'label' => 'Message', 'type' => 'textarea', 'placeholder' => 'Deploy {{status}} terminé.'],
            ['key' => 'username', 'label' => 'Bot name', 'type' => 'text', 'placeholder' => '(optional) Workless'],
        ];
    }

    /**
     * This step leaves the machine: the effect ledger must not let a replay
     * send it a second time.
     */
    public function effectKind(): string
    {
        return 'discord';
    }
}
