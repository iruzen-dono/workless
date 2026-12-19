<?php

namespace Tests\Feature;

use App\Services\StepRunner\WhatsAppRunner;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The two WhatsApp transports: the official Cloud API and a self-hosted bridge.
 *
 * Both are exercised against a fake HTTP client, so the test says something
 * about the payload we send and the errors we surface — never about a real
 * WhatsApp account, which no CI machine has.
 */
class WhatsAppStepTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // The bridge examples point at host.docker.internal, a private target:
        // the operator's opt-in is what lets a self-hosted instance reach it.
        config(['workless.http.allow_private' => true]);
    }

    public function test_a_private_bridge_is_refused_when_the_operator_did_not_opt_in(): void
    {
        config(['workless.http.allow_private' => false]);
        Http::preventStrayRequests();

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'bridge',
            'base_url' => 'http://127.0.0.1:3010',
            'to' => '33600000000',
            'mode' => 'text',
            'text' => 'hello',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);
    }

    public function test_the_cloud_api_sends_free_text_to_an_e164_number(): void
    {
        Http::fake(['*' => Http::response(['messages' => [['id' => 'wamid.ABC']]], 200)]);

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'cloud',
            'phone_number_id' => '109123456',
            'token' => 'EAAG-token',
            'to' => '+228 90 00 00 00',
            'text' => 'Le run est terminé.',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('wamid.ABC', $result['data']['message_id']);
        $this->assertSame('22890000000', $result['data']['to']);

        Http::assertSent(function (Request $request) {
            $body = $request->data();

            return $request->url() === 'https://graph.facebook.com/v21.0/109123456/messages'
                && $request->hasHeader('Authorization', 'Bearer EAAG-token')
                && $body['messaging_product'] === 'whatsapp'
                && $body['to'] === '22890000000'
                && $body['type'] === 'text'
                && $body['text']['body'] === 'Le run est terminé.';
        });
    }

    public function test_a_template_is_sent_with_its_language_and_body_parameters(): void
    {
        Http::fake(['*' => Http::response(['messages' => [['id' => 'wamid.T']]], 200)]);

        $result = (new WhatsAppRunner)->run(['status' => 'failed'], [
            'provider' => 'cloud',
            'phone_number_id' => '109123456',
            'token' => 'EAAG-token',
            'to' => '22890000000',
            'mode' => 'template',
            'template_name' => 'run_finished',
            'language' => 'fr',
            'template_params' => '{{status}}, nightly-export',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');

        Http::assertSent(function (Request $request) {
            $payload = $request->data()['template'];

            return $payload['name'] === 'run_finished'
                && $payload['language']['code'] === 'fr'
                && $payload['components'][0]['parameters'][0]['text'] === 'failed'
                && $payload['components'][0]['parameters'][1]['text'] === 'nightly-export';
        });
    }

    public function test_the_bridge_posts_to_message_with_an_optional_bearer(): void
    {
        Http::fake(['*' => Http::response(['id' => 'bridge-42'], 200)]);

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'bridge',
            'base_url' => 'http://host.docker.internal:3010/',
            'secret' => 'bridge-secret',
            'to' => '22890000000@s.whatsapp.net',
            'text' => 'Bonjour',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('bridge-42', $result['data']['message_id']);
        $this->assertSame('bridge', $result['data']['provider']);

        Http::assertSent(function (Request $request) {
            return $request->url() === 'http://host.docker.internal:3010/message'
                && $request->hasHeader('Authorization', 'Bearer bridge-secret')
                && $request->data()['to'] === '22890000000@s.whatsapp.net'
                && $request->data()['text'] === 'Bonjour';
        });
    }

    public function test_the_default_transport_is_the_self_hosted_bridge(): void
    {
        Http::fake(['*' => Http::response(['id' => 'bridge-msg-1'], 200)]);

        $result = (new WhatsAppRunner)->run([], [
            'base_url' => 'http://bridge.test',
            'to' => '22890000000',
            'text' => 'hello',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('bridge', $result['data']['provider']);
        $this->assertSame('bridge-msg-1', $result['data']['message_id']);

        Http::assertSent(fn (Request $request) => $request->url() === 'http://bridge.test/message');
    }

    public function test_a_template_on_a_bridge_is_refused_with_a_reason(): void
    {
        Http::fake();

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'bridge',
            'base_url' => 'http://host.docker.internal:3010',
            'to' => '22890000000',
            'mode' => 'template',
            'template_name' => 'run_finished',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('bridge', $result['error']);
        Http::assertNothingSent();
    }

    public function test_the_cloud_api_refuses_an_invalid_number_before_calling_out(): void
    {
        Http::fake();

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'cloud',
            'phone_number_id' => '109123456',
            'token' => 'EAAG-token',
            'to' => 'not-a-number',
            'text' => 'hi',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('E.164', $result['error']);
        Http::assertNothingSent();
    }

    public function test_a_missing_token_is_reported_without_a_call(): void
    {
        Http::fake();

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'cloud',
            'phone_number_id' => '109123456',
            'to' => '22890000000',
            'text' => 'hi',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('WHATSAPP_TOKEN', $result['error']);
        Http::assertNothingSent();
    }

    public function test_the_failure_never_echoes_the_token(): void
    {
        Http::fake(['*' => Http::response(['error' => ['message' => 'Invalid OAuth access token.']], 401)]);

        $result = (new WhatsAppRunner)->run([], [
            'provider' => 'cloud',
            'phone_number_id' => '109123456',
            'token' => 'EAAG-super-secret',
            'to' => '22890000000',
            'text' => 'hi',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('Invalid OAuth access token', $result['error']);
        $this->assertStringNotContainsString('EAAG-super-secret', $result['error']);
    }

    public function test_the_runner_describes_its_own_configuration(): void
    {
        $keys = array_column((new WhatsAppRunner)->describe(), 'key');

        foreach (['provider', 'to', 'mode', 'text', 'template_name', 'base_url'] as $key) {
            $this->assertContains($key, $keys);
        }
    }
}
