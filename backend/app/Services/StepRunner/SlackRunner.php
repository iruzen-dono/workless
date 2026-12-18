<?php

namespace App\Services\StepRunner;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use App\Support\StepBudget;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;

/**
 * Post a message to Slack through an incoming webhook.
 *
 * Works with the classic hooks.slack.com URLs. No app, no OAuth scope.
 */
class SlackRunner implements DescribesConfig, HasOutboundEffect, StepRunnerInterface
{
    use InterpolatesInput;

    private const TEXT_LIMIT = 3000;

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written.
        if ($over = StepBudget::violation('slack_message', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $url = trim((string) ($config['webhook_url'] ?? $config['url'] ?? ''));

        if ($url === '') {
            return ['success' => false, 'error' => 'Slack webhook_url is required.'];
        }

        if (! $this->isValidWebhookUrl($url)) {
            return [
                'success' => false,
                'error' => 'Slack webhook_url must be an https://hooks.slack.com/… URL.',
            ];
        }

        $text = trim($this->interpolate((string) ($config['text'] ?? $config['message'] ?? ''), $input));

        if ($text === '') {
            return ['success' => false, 'error' => 'Slack text is required.'];
        }

        if (mb_strlen($text) > self::TEXT_LIMIT) {
            $text = mb_substr($text, 0, self::TEXT_LIMIT - 1).'…';
        }

        $payload = ['text' => $text];

        if (isset($config['mrkdwn'])) {
            $payload['mrkdwn'] = filter_var($config['mrkdwn'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) ?? true;
        }
        foreach (['channel', 'username', 'icon_emoji', 'icon_url'] as $key) {
            if (! empty($config[$key])) {
                $payload[$key] = (string) $config[$key];
            }
        }
        if (! empty($config['blocks']) && is_array($config['blocks'])) {
            $payload['blocks'] = $config['blocks'];
        }

        $timeout = isset($config['timeout']) && is_numeric($config['timeout'])
            ? max(1, (int) $config['timeout'])
            : 15;

        try {
            $response = Outbound::client($timeout)->acceptJson()->asJson()->post($url, $payload);
        } catch (ConnectionException $e) {
            // The webhook URL is the credential: never echo it.
            $reason = ConnectionFailure::summary($e);

            Log::warning('SlackRunner: connection failed', ['error' => $reason]);

            return ['success' => false, 'error' => 'Could not reach Slack: '.$reason];
        }

        if ($response->failed()) {
            return $this->httpFailure($response);
        }

        return [
            'success' => true,
            'data' => [
                'channel' => 'slack',
                'text' => $text,
                'response' => trim($response->body()),
            ],
            'message' => 'Slack message sent.',
        ];
    }

    private function isValidWebhookUrl(string $url): bool
    {
        $parts = parse_url($url);

        if (! is_array($parts) || ($parts['scheme'] ?? '') !== 'https') {
            return false;
        }

        return in_array(strtolower($parts['host'] ?? ''), ['hooks.slack.com', 'hooks.slack-gov.com'], true)
            && str_starts_with($parts['path'] ?? '', '/services/');
    }

    private function httpFailure(Response $response): array
    {
        $body = mb_substr($response->body(), 0, 500);

        Log::warning('SlackRunner: webhook returned an error', [
            'status' => $response->status(),
            'body' => $body,
        ]);

        return [
            'success' => false,
            'status' => $response->status(),
            'error' => "Slack returned HTTP {$response->status()}: {$body}",
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'webhook_url', 'label' => 'Webhook URL', 'type' => 'text', 'placeholder' => 'https://hooks.slack.com/services/…', 'help' => 'Le webhook entrant du canal.'],
            ['key' => 'text', 'label' => 'Message', 'type' => 'textarea', 'placeholder' => 'Deploy {{status}} terminé.'],
            ['key' => 'channel', 'label' => 'Channel override', 'type' => 'text', 'placeholder' => '(optional) #alerts', 'help' => 'Seulement si le webhook autorise un autre canal.'],
        ];
    }

    /**
     * This step leaves the machine: the effect ledger must not let a replay
     * send it a second time.
     */
    public function effectKind(): string
    {
        return 'slack';
    }
}
