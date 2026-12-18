<?php

namespace Tests\Feature;

use App\Services\StepRunner\EmailRunner;
use Tests\TestCase;

/**
 * A queue worker is one process for every workspace. Laravel's MailManager
 * caches a mailer per name (`$this->mailers[$name]`), and EmailRunner builds
 * its SMTP mailer under the same name, `integration`, from each workspace's
 * settings — so the host of the first run stuck for every later one. Seen
 * live: a workspace whose integration points at host.docker.internal failed
 * with the previous workspace's host in the error.
 */
class EmailRunnerMailerCacheTest extends TestCase
{
    public function test_each_run_dials_its_own_smtp_host(): void
    {
        config(['workless.http.allow_private' => true]);

        $first = (new EmailRunner)->run([], [
            'to' => 'a@workless.test', 'subject' => 's', 'body' => 'b',
            'host' => 'smtp-one.invalid', 'port' => 2525, 'encryption' => 'none',
        ]);

        $second = (new EmailRunner)->run([], [
            'to' => 'a@workless.test', 'subject' => 's', 'body' => 'b',
            'host' => 'smtp-two.invalid', 'port' => 2525, 'encryption' => 'none',
        ]);

        $this->assertFalse($first['success']);
        $this->assertStringContainsString('smtp-one.invalid', $first['error']);

        $this->assertFalse($second['success']);
        $this->assertStringContainsString(
            'smtp-two.invalid',
            $second['error'],
            'the second run must dial its own host, not the mailer cached for the first'
        );
    }
}
