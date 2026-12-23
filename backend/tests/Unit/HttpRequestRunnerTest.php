<?php

namespace Tests\Unit;

use App\Services\StepRunner\HttpRequestRunner;
use App\Services\StepRunner\HttpTargetGuard;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class HttpRequestRunnerTest extends TestCase
{
    public function test_loopback_is_refused(): void
    {
        Http::fake();

        $result = (new HttpRequestRunner)->run([], ['url' => 'http://127.0.0.1/admin']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);
        $this->assertStringContainsString('127.0.0.1', $result['error']);
        // The refusal names its way out: http_request goes through inspect(),
        // not hostRefusal(), and used to stop at "a step cannot reach it".
        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', $result['error']);
        Http::assertNothingSent();
    }

    public function test_the_metadata_endpoint_is_refused(): void
    {
        Http::fake();

        $result = (new HttpRequestRunner)->run([], [
            'url' => 'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('169.254.169.254', $result['error']);
        Http::assertNothingSent();
    }

    public function test_a_name_resolving_to_a_private_address_is_refused(): void
    {
        Http::fake();

        // `localhost` is a name, not a literal IP: the check has to resolve it,
        // otherwise a public-looking name would reach the loopback.
        $result = (new HttpRequestRunner)->run([], ['url' => 'http://localhost:8000/api/auth/me']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('127.0.0.1', $result['error']);
        Http::assertNothingSent();
    }

    public function test_a_private_literal_is_refused(): void
    {
        Http::fake();

        foreach (['http://10.0.0.5/', 'http://192.168.1.1/', 'http://172.16.0.1/', 'http://[::1]/'] as $url) {
            $result = (new HttpRequestRunner)->run([], ['url' => $url]);

            $this->assertFalse($result['success'], $url.' should be refused');
        }

        Http::assertNothingSent();
    }

    public function test_ipv4_mapped_ipv6_is_refused(): void
    {
        Http::fake();

        // ::ffff:127.0.0.1 is 16 bytes whose first byte is 0: the fc/fd/fe/ff
        // branches never see it, so it reached the loopback.
        foreach (['http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/', 'http://[::ffff:7f00:1]/'] as $url) {
            $result = (new HttpRequestRunner)->run([], ['url' => $url]);

            $this->assertFalse($result['success'], $url.' should be refused');
        }

        Http::assertNothingSent();
    }

    public function test_numeric_host_forms_are_refused(): void
    {
        Http::fake();

        // inet_aton syntax and a trailing dot: curl accepts them as addresses,
        // a plain resolver does not — so they are refused instead of guessed.
        foreach (['http://2130706433/', 'http://0x7f.0.0.1/', 'http://127.1/', 'http://127.0.0.1./'] as $url) {
            $result = (new HttpRequestRunner)->run([], ['url' => $url]);

            $this->assertFalse($result['success'], $url.' should be refused');
        }

        Http::assertNothingSent();
    }

    public function test_nat64_and_site_local_ipv6_are_refused(): void
    {
        Http::fake();

        foreach (['http://[64:ff9b::7f00:1]/', 'http://[fec0::1]/'] as $url) {
            $result = (new HttpRequestRunner)->run([], ['url' => $url]);

            $this->assertFalse($result['success'], $url.' should be refused');
        }

        Http::assertNothingSent();
    }

    public function test_a_name_that_does_not_resolve_is_refused(): void
    {
        Http::fake();

        // Fail closed: an empty answer used to mean "allowed", which let any
        // parser disagreement between us and curl through.
        $result = (new HttpRequestRunner)->run([], ['url' => 'http://does-not-exist.invalid/']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('resolve', $result['error']);
        Http::assertNothingSent();
    }

    public function test_the_checked_address_is_the_one_the_client_dials(): void
    {
        $target = HttpTargetGuard::inspect('https://example.com/page');

        $this->assertNull($target['rejection']);
        $this->assertNotEmpty($target['resolve']);

        foreach ($target['resolve'] as $entry) {
            $this->assertStringStartsWith('example.com:443:', $entry);
        }
    }

    public function test_another_scheme_is_refused(): void
    {
        Http::fake();

        $result = (new HttpRequestRunner)->run([], ['url' => 'file:///etc/passwd']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('http://', $result['error']);
        Http::assertNothingSent();
    }

    public function test_a_public_url_is_called_and_a_redirect_is_not_followed(): void
    {
        Http::fake([
            'https://example.com/start' => Http::response('', 302, [
                'Location' => 'http://127.0.0.1/secret',
            ]),
        ]);

        $result = (new HttpRequestRunner)->run([], ['url' => 'https://example.com/start']);

        // The 3xx comes back as the step result: nothing chases the Location
        // header into a target the guard would have refused.
        $this->assertSame(302, $result['status']);
        $this->assertSame('', $result['body']);
        Http::assertSentCount(1);
        Http::assertNotSent(fn ($request) => str_contains($request->url(), '127.0.0.1'));
    }

    public function test_the_opt_in_allows_a_private_target(): void
    {
        config(['workless.http.allow_private' => true]);

        Http::fake(['http://192.168.1.10/status' => Http::response(['ok' => true], 200)]);

        $result = (new HttpRequestRunner)->run([], ['url' => 'http://192.168.1.10/status']);

        $this->assertTrue($result['success']);
        $this->assertSame(200, $result['status']);
    }
}
