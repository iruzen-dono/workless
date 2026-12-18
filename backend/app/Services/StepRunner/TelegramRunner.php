<?php

namespace App\Services\StepRunner;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use App\Support\StepBudget;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;

/**
 * Send a message through the Telegram Bot API.
 *
 * The bot token belongs to the user (BotFather) and may live in the step config
 * or in TELEGRAM_BOT_TOKEN. It is never written to logs or error messages.
 */
class TelegramRunner implements DescribesConfig, HasOutboundEffect, StepRunnerInterface
{
    use InterpolatesInput;

    private const TEXT_LIMIT = 4096;

    private const PARSE_MODES = ['Markdown', 'MarkdownV2', 'HTML'];

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written.
        if ($over = StepBudget::violation('telegram_message', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $token = trim((string) ($config['bot_token'] ?? ''));
        if ($token === '') {
            $token = trim((string) config('services.telegram.token', env('TELEGRAM_BOT_TOKEN', '')));
        }

        if ($token === '') {
            return [
                'success' => false,
                'error' => 'Missing Telegram bot token. Set it on the step or define TELEGRAM_BOT_TOKEN.',
            ];
        }

        $chatId = trim($this->interpolate((string) ($config['chat_id'] ?? ''), $input));

        if ($chatId === '') {
            return ['success' => false, 'error' => 'Telegram chat_id is required.'];
        }

        $text = trim($this->interpolate((string) ($config['text'] ?? $config['message'] ?? ''), $input));

        if ($text === '') {
            return ['success' => false, 'error' => 'Telegram text is required.'];
        }

        if (mb_strlen($text) > self::TEXT_LIMIT) {
            $text = mb_substr($text, 0, self::TEXT_LIMIT - 1).'…';
        }

        $payload = ['chat_id' => $chatId, 'text' => $text];

        if (! empty($config['parse_mode'])) {
            if (! in_array($config['parse_mode'], self::PARSE_MODES, true)) {
                return [
                    'success' => false,
                    'error' => 'Telegram parse_mode must be one of: '.implode(', ', self::PARSE_MODES).'.',
                ];
            }
            $payload['parse_mode'] = $config['parse_mode'];
        }

        if (isset($config['disable_web_page_preview'])) {
            $payload['disable_web_page_preview'] = filter_var(
                $config['disable_web_page_preview'],
                FILTER_VALIDATE_BOOLEAN,
                FILTER_NULL_ON_FAILURE
            ) ?? true;
        }

        $timeout = isset($config['timeout']) && is_numeric($config['timeout'])
            ? max(1, (int) $config['timeout'])
            : 15;

        try {
            $response = Outbound::client($timeout)->acceptJson()->asJson()
                ->post("https://api.telegram.org/bot{$token}/sendMessage", $payload);
        } catch (ConnectionException $e) {
            // The framework message carries the request URL — and that URL holds
            // the bot token. Summary keeps the cURL line, drops the URL.
            $reason = ConnectionFailure::summary($e);

            Log::warning('TelegramRunner: connection failed', ['error' => $reason]);

            return ['success' => false, 'error' => 'Could not reach Telegram: '.$reason];
        }

        $data = $response->json();

        if ($response->failed() || ! ($data['ok'] ?? false)) {
            return $this->apiFailure($response, is_array($data) ? $data : []);
        }

        $message = $data['result'] ?? [];

        return [
            'success' => true,
            'data' => [
                'channel' => 'telegram',
                'message_id' => $message['message_id'] ?? null,
                'chat_id' => $message['chat']['id'] ?? $chatId,
                'text' => $message['text'] ?? $text,
            ],
            'message' => 'Telegram message sent.',
        ];
    }

    private function apiFailure(Response $response, array $data): array
    {
        // Never echo the request URL: it contains the bot token.
        $description = $data['description'] ?? mb_substr($response->body(), 0, 300);

        Log::warning('TelegramRunner: API returned an error', [
            'status' => $response->status(),
            'description' => $description,
        ]);

        return [
            'success' => false,
            'status' => $response->status(),
            'error' => "Telegram returned HTTP {$response->status()}: {$description}",
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'bot_token', 'label' => 'Bot token', 'type' => 'password', 'placeholder' => '123456:ABC… (ou TELEGRAM_BOT_TOKEN)', 'help' => 'Laisse vide si le workspace en a un dans Intégrations.'],
            ['key' => 'chat_id', 'label' => 'Chat ID', 'type' => 'text', 'placeholder' => '-1001234567890', 'help' => 'Le salon ou l\'utilisateur qui reçoit.'],
            ['key' => 'text', 'label' => 'Message', 'type' => 'textarea', 'placeholder' => 'Deploy {{status}} terminé.'],
            ['key' => 'parse_mode', 'label' => 'Parse mode', 'type' => 'select', 'options' => [['value' => '', 'label' => 'Texte brut'], ['value' => 'HTML', 'label' => 'HTML'], ['value' => 'Markdown', 'label' => 'Markdown'], ['value' => 'MarkdownV2', 'label' => 'MarkdownV2']]],
        ];
    }

    /**
     * This step leaves the machine: the effect ledger must not let a replay
     * send it a second time.
     */
    public function effectKind(): string
    {
        return 'telegram';
    }
}
