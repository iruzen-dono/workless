<?php

namespace Tests\Unit;

use App\Services\StepRunner\DiscordRunner;
use App\Services\StepRunner\SlackRunner;
use App\Services\StepRunner\StepRunnerService;
use App\Services\StepRunner\TelegramRunner;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class MessagingRunnerTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config(['services.telegram.token' => null]);
    }

    private function discordConfig(array $overrides = []): array
    {
        return array_merge([
            'webhook_url' => 'https://discord.com/api/webhooks/123/token',
            'content' => 'Deploy {{status}} on {{env}}',
        ], $overrides);
    }

    public function test_discord_posts_the_interpolated_content_and_returns_the_message(): void
    {
        Http::fake([
            'discord.com/api/webhooks/*' => Http::response([
                'id' => '999',
                'channel_id' => '42',
                'content' => 'Deploy done on prod',
            ]),
        ]);

        $result = (new DiscordRunner)->run(
            ['status' => 'done', 'env' => 'prod'],
            $this->discordConfig(['username' => 'Workless'])
        );

        $this->assertTrue($result['success']);
        $this->assertSame('999', $result['data']['message_id']);
        $this->assertSame('42', $result['data']['channel_id']);

        Http::assertSent(function (Request $request) {
            return str_starts_with($request->url(), 'https://discord.com/api/webhooks/123/token?wait=true')
                && $request->data()['content'] === 'Deploy done on prod'
                && $request->data()['username'] === 'Workless';
        });
    }

    public function test_discord_rejects_a_missing_or_foreign_webhook(): void
    {
        Http::fake();

        $missing = (new DiscordRunner)->run([], ['content' => 'hi']);
        $this->assertFalse($missing['success']);
        $this->assertStringContainsString('webhook_url is required', $missing['error']);

        $foreign = (new DiscordRunner)->run([], [
            'webhook_url' => 'https://evil.example.com/api/webhooks/1/x',
            'content' => 'hi',
        ]);
        $this->assertFalse($foreign['success']);
        $this->assertStringContainsString('discord.com', $foreign['error']);

        Http::assertNothingSent();
    }

    public function test_discord_truncates_content_to_the_platform_limit(): void
    {
        Http::fake(['discord.com/*' => Http::response(['id' => '1'])]);

        (new DiscordRunner)->run([], $this->discordConfig(['content' => str_repeat('a', 2500)]));

        Http::assertSent(fn (Request $request) => mb_strlen($request->data()['content']) === 2000);
    }

    public function test_discord_reports_a_webhook_error(): void
    {
        Http::fake(['discord.com/*' => Http::response(['message' => 'Unknown Webhook'], 404)]);

        $result = (new DiscordRunner)->run([], $this->discordConfig());

        $this->assertFalse($result['success']);
        $this->assertSame(404, $result['status']);
        $this->assertStringContainsString('Unknown Webhook', $result['error']);
    }

    public function test_slack_posts_text(): void
    {
        Http::fake([
            'hooks.slack.com/services/*' => Http::response('ok'),
        ]);

        $result = (new SlackRunner)->run(
            ['name' => 'Ada'],
            [
                'webhook_url' => 'https://hooks.slack.com/services/T000/B000/XXXX',
                'text' => 'Hello {{name}}',
                'channel' => '#alerts',
            ]
        );

        $this->assertTrue($result['success']);
        $this->assertSame('ok', $result['data']['response']);

        Http::assertSent(function (Request $request) {
            return $request->url() === 'https://hooks.slack.com/services/T000/B000/XXXX'
                && $request->data()['text'] === 'Hello Ada'
                && $request->data()['channel'] === '#alerts';
        });
    }

    public function test_slack_rejects_a_foreign_url_and_surfaces_errors(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('invalid_payload', 400)]);

        $foreign = (new SlackRunner)->run([], [
            'webhook_url' => 'https://example.com/services/x',
            'text' => 'hi',
        ]);
        $this->assertFalse($foreign['success']);

        $error = (new SlackRunner)->run([], [
            'webhook_url' => 'https://hooks.slack.com/services/T/B/X',
            'text' => 'hi',
        ]);
        $this->assertFalse($error['success']);
        $this->assertSame(400, $error['status']);
        $this->assertStringContainsString('invalid_payload', $error['error']);
    }

    public function test_telegram_sends_and_returns_message_id(): void
    {
        Http::fake([
            'api.telegram.org/*' => Http::response([
                'ok' => true,
                'result' => ['message_id' => 77, 'chat' => ['id' => -100123], 'text' => 'Build 42 green'],
            ]),
        ]);

        $result = (new TelegramRunner)->run(
            ['build' => 42],
            [
                'bot_token' => '123:abc',
                'chat_id' => '-100123',
                'text' => 'Build {{build}} green',
                'parse_mode' => 'HTML',
            ]
        );

        $this->assertTrue($result['success']);
        $this->assertSame(77, $result['data']['message_id']);
        $this->assertSame(-100123, $result['data']['chat_id']);

        Http::assertSent(function (Request $request) {
            return $request->url() === 'https://api.telegram.org/bot123:abc/sendMessage'
                && $request->data()['chat_id'] === '-100123'
                && $request->data()['text'] === 'Build 42 green'
                && $request->data()['parse_mode'] === 'HTML';
        });
    }

    public function test_telegram_chat_id_can_come_from_the_input(): void
    {
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true, 'result' => ['message_id' => 1]])]);

        $result = (new TelegramRunner)->run(
            ['chat' => ['id' => 555]],
            ['bot_token' => '123:abc', 'chat_id' => '{{chat.id}}', 'text' => 'hi']
        );

        $this->assertTrue($result['success']);
        Http::assertSent(fn (Request $request) => $request->data()['chat_id'] === '555');
    }

    public function test_telegram_requires_a_token_before_any_request(): void
    {
        Http::fake();

        $result = (new TelegramRunner)->run([], ['chat_id' => '1', 'text' => 'hi']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('TELEGRAM_BOT_TOKEN', $result['error']);
        Http::assertNothingSent();
    }

    public function test_telegram_token_can_come_from_config(): void
    {
        config(['services.telegram.token' => '999:env']);
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true, 'result' => ['message_id' => 2]])]);

        $result = (new TelegramRunner)->run([], ['chat_id' => '1', 'text' => 'hi']);

        $this->assertTrue($result['success']);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'bot999:env'));
    }

    public function test_telegram_ok_false_is_a_failure(): void
    {
        Http::fake([
            'api.telegram.org/*' => Http::response([
                'ok' => false,
                'description' => 'Bad Request: chat not found',
            ], 400),
        ]);

        $result = (new TelegramRunner)->run([], [
            'bot_token' => '123:abc',
            'chat_id' => '404',
            'text' => 'hi',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('chat not found', $result['error']);
        $this->assertStringNotContainsString('123:abc', $result['error']);
    }

    public function test_telegram_rejects_an_unknown_parse_mode(): void
    {
        Http::fake();

        $result = (new TelegramRunner)->run([], [
            'bot_token' => '123:abc',
            'chat_id' => '1',
            'text' => 'hi',
            'parse_mode' => 'LaTeX',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('parse_mode', $result['error']);
        Http::assertNothingSent();
    }

    public function test_connection_failures_are_reported_not_thrown(): void
    {
        Http::fake(function () {
            throw new ConnectionException('Connection timed out');
        });

        $discord = (new DiscordRunner)->run([], $this->discordConfig());
        $slack = (new SlackRunner)->run([], [
            'webhook_url' => 'https://hooks.slack.com/services/T/B/X',
            'text' => 'hi',
        ]);
        $telegram = (new TelegramRunner)->run([], [
            'bot_token' => '123:abc',
            'chat_id' => '1',
            'text' => 'hi',
        ]);

        $this->assertFalse($discord['success']);
        $this->assertFalse($slack['success']);
        $this->assertFalse($telegram['success']);
    }

    public function test_a_connection_failure_never_echoes_the_url_that_holds_the_credential(): void
    {
        // Guzzle's ConnectException message ends with " for <request url>", and
        // for Telegram / Discord / Slack that URL is the credential. Both the
        // step error and the log line used to carry it verbatim.
        Http::fake(function () {
            throw new ConnectionException(
                'cURL error 28: Connection timed out after 10000 milliseconds (see https://curl.se/libcurl/c/libcurl-errors.html) for https://api.telegram.org/bot123:supersecret/sendMessage'
            );
        });

        $telegram = (new TelegramRunner)->run([], [
            'bot_token' => '123:supersecret',
            'chat_id' => '1',
            'text' => 'hi',
        ]);
        $discord = (new DiscordRunner)->run([], $this->discordConfig());

        $this->assertFalse($telegram['success']);
        $this->assertStringContainsString('Could not reach Telegram', $telegram['error']);
        $this->assertStringContainsString('cURL error 28', $telegram['error']);
        $this->assertStringNotContainsString('supersecret', $telegram['error']);
        $this->assertStringNotContainsString('api.telegram.org', $telegram['error']);

        $this->assertFalse($discord['success']);
        $this->assertStringNotContainsString('supersecret', $discord['error']);
        $this->assertStringNotContainsString('api.telegram.org', $discord['error']);
    }

    public function test_step_runner_service_exposes_the_messaging_types(): void
    {
        Http::fake(['hooks.slack.com/*' => Http::response('ok')]);

        $service = new StepRunnerService;

        $result = $service->run('slack_message', [], [
            'webhook_url' => 'https://hooks.slack.com/services/T/B/X',
            'text' => 'from the service',
        ]);

        $this->assertTrue($result['success']);
    }

    public function test_the_messaging_runners_refuse_to_follow_a_redirect(): void
    {
        $seen = [];

        Http::fake(function ($request, $options) use (&$seen) {
            $seen[] = $options['allow_redirects'] ?? null;

            return Http::response(['ok' => true, 'result' => ['message_id' => 1]], 200);
        });

        (new SlackRunner)->run([], ['webhook_url' => 'https://hooks.slack.com/services/T/B/X', 'text' => 'hi']);
        (new DiscordRunner)->run([], $this->discordConfig(['content' => 'hi']));
        (new TelegramRunner)->run([], ['bot_token' => '123:abc', 'chat_id' => '-100123', 'text' => 'hi']);

        $this->assertCount(3, $seen);

        foreach ($seen as $allow) {
            $this->assertFalse($allow, 'a notification runner must not follow a redirect: the address was judged once');
        }
    }
}
