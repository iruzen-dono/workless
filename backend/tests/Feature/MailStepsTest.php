<?php

namespace Tests\Feature;

use App\Services\StepRunner\MailFetchRunner;
use App\Services\StepRunner\MailListRunner;
use App\Services\StepRunner\StepRunnerInterface;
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

    protected function setUp(): void
    {
        parent::setUp();

        // A self-hosted instance reading its own LAN: the fake server listens
        // on loopback, which the target rule refuses unless the operator opted
        // in — exactly the situation WORKLESS_HTTP_ALLOW_PRIVATE exists for.
        config(['workless.http.allow_private' => true]);
    }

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

    public function test_a_private_mailbox_is_refused_when_the_operator_did_not_opt_in(): void
    {
        config(['workless.http.allow_private' => false]);

        $server = FakeImapServer::start($this->fixture);

        try {
            $result = (new MailListRunner)->run([], $this->config($server));
            $commands = $server->commands();
        } finally {
            $server->stop();
        }

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);

        // Refused before dialling: the server never said hello.
        $this->assertStringNotContainsString('LOGIN', $commands);
        $this->assertStringNotContainsString('C: ', $commands);
    }

    public function test_encryption_none_is_refused_for_a_public_mailbox(): void
    {
        // Opted in, so the address rule says nothing — the clear-text rule
        // still applies, and it does not follow the opt-in on purpose.
        config(['workless.http.allow_private' => true]);

        $result = (new MailListRunner)->run([], [
            'host' => '203.0.113.10',
            'username' => 'test',
            'password' => 'secret',
            'encryption' => 'none',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('encryption: none', $result['error']);
        $this->assertStringContainsString('ssl', $result['error']);
    }

    public function test_an_incomplete_connection_says_which_field_is_missing(): void
    {
        $result = (new MailListRunner)->run([], ['host' => '127.0.0.1', 'username' => 'test', 'encryption' => 'none']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('password', $result['error']);
        $this->assertStringContainsString('incomplete', $result['error']);
    }

    public function test_a_uid_that_is_not_a_number_is_refused_before_any_connection(): void
    {
        $result = (new MailFetchRunner)->run([], [
            'host' => '127.0.0.1',
            'username' => 'test',
            'password' => 'secret',
            'encryption' => 'none',
            'uid' => 'abc',
        ]);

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

    /**
     * The budget is judged before the socket: a step stored — or an integration
     * filled — before the rule existed must never hold a worker past the point
     * the queue kills it. The fake server logs every line it receives, so an
     * empty dialogue is the proof that nothing connected.
     */
    public function test_the_list_runner_refuses_a_timeout_over_the_budget_before_connecting(): void
    {
        $this->assertRefusedWithoutDialogue(new MailListRunner);
    }

    public function test_the_fetch_runner_refuses_a_timeout_over_the_budget_before_connecting(): void
    {
        $this->assertRefusedWithoutDialogue(new MailFetchRunner);
    }

    private function assertRefusedWithoutDialogue(StepRunnerInterface $runner): void
    {
        $server = FakeImapServer::start($this->fixture);

        try {
            $result = $runner->run([], $this->config($server) + [
                'uid' => '1',
                'timeout' => 3600,
            ]);
            $commands = $server->commands();
        } finally {
            $server->stop();
        }

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('.timeout', (string) $result['error']);
        $this->assertSame('', trim($commands), 'nothing may reach the server');
    }
}
