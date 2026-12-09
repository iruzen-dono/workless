<?php

namespace Tests\Feature;

use App\Services\StepRunner\ImageRunner;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The image step: one call out, one file written, one path returned.
 *
 * Both providers are exercised against a fake HTTP client, so the test says
 * something about the payload we send and the file we keep — not about a model
 * being installed on the machine running it.
 */
class ImageStepTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');

        // The `a1111` preset points at loopback, which is the case the
        // operator's opt-in exists for; the refusals below turn it off.
        config(['workless.http.allow_private' => true]);
    }

    public function test_a_loopback_base_url_is_refused_when_the_operator_did_not_opt_in(): void
    {
        config(['workless.http.allow_private' => false]);
        Http::preventStrayRequests();

        $result = (new ImageRunner)->run([], [
            'provider' => 'a1111',
            'base_url' => 'http://127.0.0.1:7860',
            'prompt' => 'a lighthouse at dusk',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);
        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', $result['error']);
    }

    public function test_an_image_url_returned_by_the_server_is_judged_before_being_fetched(): void
    {
        config(['workless.http.allow_private' => false]);

        Http::fake([
            '*/images/generations' => Http::response([
                'data' => [['url' => 'http://169.254.169.254/latest/meta-data/']],
            ], 200),
        ]);

        $result = (new ImageRunner)->run([], [
            'provider' => 'openai',
            'api_key' => 'sk-test',
            // An IP literal: the test's resolver has no say, and this address
            // is public as far as the rule is concerned.
            'base_url' => 'https://203.0.113.10/v1',
            'prompt' => 'a lighthouse at dusk',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('refuses to fetch', $result['error']);
        $this->assertStringContainsString('private or reserved', $result['error']);

        Http::assertNotSent(fn ($request) => str_contains($request->url(), '169.254'));
    }

    public function test_a1111_writes_the_returned_image_and_reports_its_path(): void
    {
        $png = base64_encode('not-really-a-png-but-bytes');

        Http::fake([
            '*/sdapi/v1/txt2img' => Http::response(['images' => [$png]], 200),
        ]);

        $result = (new ImageRunner)->run([], [
            'provider' => 'a1111',
            'base_url' => 'http://127.0.0.1:7860',
            'prompt' => 'a lighthouse at dusk',
            'size' => '512x512',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('a1111', $result['data']['provider']);
        $this->assertSame(512, $result['data']['width']);
        Storage::disk('local')->assertExists($result['data']['path']);
        $this->assertSame(
            'not-really-a-png-but-bytes',
            Storage::disk('local')->get($result['data']['path'])
        );

        Http::assertSent(function (Request $request) {
            $body = $request->data();

            return $request->url() === 'http://127.0.0.1:7860/sdapi/v1/txt2img'
                && $body['prompt'] === 'a lighthouse at dusk'
                && $body['width'] === 512
                && $body['height'] === 512
                && $body['batch_size'] === 1;
        });
    }

    public function test_a_custom_endpoint_uses_the_images_route_and_the_bearer_token(): void
    {
        Http::fake([
            '*/images/generations' => Http::response([
                'data' => [['b64_json' => base64_encode('bytes-from-a-proxy')]],
            ], 200),
        ]);

        $result = (new ImageRunner)->run([], [
            'provider' => 'custom',
            'base_url' => 'http://box.local:8080/v1',
            'api_key' => 'secret-token',
            'model' => 'sdxl',
            'prompt' => 'a paper boat',
            'size' => '768x768',
        ]);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('sdxl', $result['data']['model']);
        $this->assertSame(768, $result['data']['height']);

        Http::assertSent(function (Request $request) {
            return $request->url() === 'http://box.local:8080/v1/images/generations'
                && $request->hasHeader('Authorization', 'Bearer secret-token')
                && $request->data()['model'] === 'sdxl';
        });
    }

    public function test_a_custom_endpoint_without_a_base_url_is_refused_before_any_call(): void
    {
        Http::fake();

        $result = (new ImageRunner)->run([], [
            'provider' => 'custom',
            'prompt' => 'anything',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('base_url', $result['error']);
        Http::assertNothingSent();
    }

    public function test_an_empty_prompt_is_refused(): void
    {
        Http::fake();

        $result = (new ImageRunner)->run([], ['provider' => 'a1111', 'prompt' => '   ']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('prompt', $result['error']);
        Http::assertNothingSent();
    }

    public function test_the_prompt_is_interpolated_from_the_previous_step(): void
    {
        Http::fake([
            '*/sdapi/v1/txt2img' => Http::response(['images' => [base64_encode('x')]], 200),
        ]);

        (new ImageRunner)->run(['response' => 'a red fox in the snow'], [
            'provider' => 'a1111',
            'base_url' => 'http://127.0.0.1:7860',
            'prompt' => '{{response}}',
            'size' => '256x256',
        ]);

        Http::assertSent(fn (Request $request) => $request->data()['prompt'] === 'a red fox in the snow');
    }

    public function test_the_runner_describes_its_own_configuration(): void
    {
        $keys = array_column((new ImageRunner)->describe(), 'key');

        $this->assertContains('provider', $keys);
        $this->assertContains('base_url', $keys);
        $this->assertContains('prompt', $keys);
        $this->assertContains('disk', $keys);
    }
}
