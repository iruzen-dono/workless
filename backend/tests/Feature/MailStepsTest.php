<?php

namespace Tests\Feature;

use App\Services\StepRunner\MailFetchRunner;
use App\Services\StepRunner\MailListRunner;
use App\Services\StepRunner\StepRunnerService;
use Tests\Support\FakeImapServer;
use Tests\TestCase;

/**
 * The two mail steps, against a socket that speaks IMAP.
 *
 * Every assertion about a filter is read back from the dialogue the server
 * logged: `UNSEEN` on the wire is the only proof that the option did anything.
 * No account, no network, no credentials.
 */
class MailStepsTest extends TestCase
{
    /** @var list<array<string, mixed>> */
    private array $fixture = [
        [
            'uid' => 1, 'seen' => true, 'from_name' => 'Alix', 'from_address' => 'alix@example.org',
            'to' => 'moi@example.org', 'subject' => 'Rapport du matin',
            'date' => 'Fri, 04 Dec 2026 09:01:00 +0000', 'text' => 'Tout va bien ce matin.',
        ],
        [
            'uid' => 2, 'seen' => false, 'from_name' => 'Bob', 'from_address' => 'bob@example.com',
            'to' => 'moi@example.org', 'subject' => 'Facture de novembre',
            'date' => 'Fri, 04 Dec 2026 10:30:00 +0000', 'text' => "Bonjour,\n\nVoici la facture.\n",
            'attachments' => [['name' => 'facture.pdf', 'type' => 'application/pdf', 'size' => 2048]],
        ],
        [
            'uid' => 3, 'seen' => false, 'from_name' => 'Alix', 'from_address' => 'alix@example.org',
            'to' => 'moi@example.org', 'subject' => 'Re: Rapport du matin',
            'date' => 'Sat, 05 Dec 2026 08:00:00 +0000', 'text' => 'Petite correction : rien à signaler.',
        ],
    ];

    private function config(FakeImapServer $server): array
    {
        return [
            'host' => '127.0.0.1',
            'port' => $server->port(),
            'username' => 'test',
            'password' => 'secret',
            'encryption' => 'none',
        ];
    }

    public function test_a_list_returns_headers_and_a_bounded_excerpt(): void
    {
        $server = FakeImapServer::start($this->fixture);

        try {
            $result = (new MailListRunner)->run([], $this->config($server) + ['limit' => 10]);
        } finally {
            $server->stop();
        }

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame(3, $result['count']);
        $this->assertSame([3, 2, 1], array_column($result['messages'], 'uid'), 'le plus récent d’abord');
        $this->assertSame('Rapport du matin', $result['messages'][2]['subject']);
        $this->assertSame('alix@example.org', $result['messages'][2]['from']['address']);
        $this->assertTrue($result['messages'][2]['seen']);
        $this->assertFalse($result['messages'][0]['seen']);
        $this->assertStringContainsString('Petite correction', $result['messages'][0]['excerpt']);
        $this->assertLessThanOrEqual(281, mb_strlen($result['messages'][0]['excerpt']));
    }

    public function test_headers_only_when_the_excerpt_is_turned_off(): void
    {
        $server = FakeImapServer::start($this->fixture);

        try {
            $result = (new MailListRunner)->run([], $this->config($server) + [
                'limit' => 10,
                'excerpt' => 'false',
            ]);
            $commands = $server->commands();
        } finally {
            $server->stop();
        }

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('', $result['messages'][0]['excerpt']);

        // The whole point of the option: no body crosses the socket.
        $this->assertStringNotContainsString('RFC822.TEXT', $commands);
        $this->assertStringContainsString('RFC822.HEADER', $commands);
    }

    public function test_filters_reach_the_server_as_imap_criteria(): void
    {
        $server = FakeImapServer::start($this->fixture);

        try {
            $result = (new MailListRunner)->run([], $this->config($server) + [
                'unseen' => 'true',
                'from' => 'bob',
                'subject' => 'facture',
            ]);
            $commands = $server->commands();
        } finally {
            $server->stop();
        }

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame([2], array_column($result['messages'], 'uid'));
        $this->assertStringContainsString('UNSEEN', $commands);
        $this->assertStringContainsString('FROM "bob"', $commands);
    }

    public function test_a_limit_is_a_page_and_never_more_than_fifty(): void
    {
        $server = FakeImapServer::start($this->fixture);

        try {
            $result = (new MailListRunner)->run([], $this->config($server) + ['limit' => 99]);
        } finally {
            $server->stop();
        }

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame(50, $result['limit']);
    }

    public function test_fetch_returns_the_text_and_the_attachments_as_metadata(): void
    {
        $server = FakeImapServer::start($this->fixture);

        try {
            $result = (new MailFetchRunner)->run([], $this->config($server) + ['uid' => '2']);
        } finally {
            $server->stop();
        }

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame(2, $result['uid']);
        $this->assertStringContainsString('Voici la facture', $result['text']);
        $this->assertSame('moi@example.org', $result['to'][0]['address']);
        $this->assertNotEmpty($result['attachments']);
        $this->assertSame('facture.pdf', $result['attachments'][0]['name']);
        $this->assertSame('application/pdf', $result['attachments'][0]['type']);

        // Metadata only: the encoded payload must not travel through the run.
        $this->assertArrayNotHasKey('content', $result['attachments'][0]);
        $this->assertStringNotContainsString(base64_encode(str_repeat('x', 2048)), $result['text']);
    }

    public function test_without_an_integration_the_step_says_what_to_connect(): void
    {
        $result = (new MailListRunner)->run([], ['limit' => 5]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('imap', $result['error']);
        $this->assertStringContainsString('Integrations', $result['error']);
        $this->assertStringContainsString('host', $result['error']);
    }

    public function test_a_uid_that_is_not_a_number_is_refused_before_any_connection(): void
    {
        $result = (new MailFetchRunner)->run([], ['host' => '127.0.0.1', 'uid' => 'abc']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('number', $result['error']);
    }

    public function test_both_types_are_registered_and_describe_their_fields(): void
    {
        $service = app(StepRunnerService::class);

        $this->assertContains('mail_list', $service->validStepTypes());
        $this->assertContains('mail_fetch', $service->validStepTypes());
        $this->assertNotEmpty($service->describe('mail_list'));
        $this->assertNotEmpty($service->describe('mail_fetch'));
    }
}
