<?php

namespace Tests\Unit;

use App\Support\ConnectionFailure;
use Illuminate\Http\Client\ConnectionException;
use Tests\TestCase;

class ConnectionFailureTest extends TestCase
{
    public function test_it_keeps_the_curl_line_and_drops_the_request_url(): void
    {
        $e = new ConnectionException(
            'cURL error 28: Connection timed out after 10000 milliseconds (see https://curl.se/libcurl/c/libcurl-errors.html) for https://api.telegram.org/bot123:supersecret/sendMessage'
        );

        $summary = ConnectionFailure::summary($e);

        $this->assertStringContainsString('cURL error 28', $summary);
        $this->assertStringNotContainsString('supersecret', $summary);
        $this->assertStringNotContainsString('api.telegram.org', $summary);
    }

    public function test_a_url_anywhere_in_the_message_is_redacted(): void
    {
        $e = new ConnectionException('Failed to open stream: https://discord.com/api/webhooks/1/secret refused');

        $summary = ConnectionFailure::summary($e);

        $this->assertStringNotContainsString('secret', $summary);
        $this->assertStringContainsString('[url]', $summary);
    }

    public function test_a_message_without_a_url_is_kept_as_is(): void
    {
        $this->assertSame(
            'Connection timed out',
            ConnectionFailure::summary(new ConnectionException('Connection timed out'))
        );
    }

    public function test_an_empty_message_still_says_something(): void
    {
        $this->assertSame(
            'Connection failed.',
            ConnectionFailure::summary(new ConnectionException(''))
        );
    }
}
