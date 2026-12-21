<?php

namespace Tests\Feature;

use App\Services\StepRunner\CodeRunner;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The `code` step's boundary is the sandbox container, not the Node vm.
 *
 * When `WORKLESS_SANDBOX_URL` is set the runner must send the code there and
 * read the answer back — nothing about that contract was pinned, so a change
 * to the URL shape, the body keys or the timeout would have gone unnoticed
 * while the step kept "working" in the vm path.
 */
class CodeSandboxServiceTest extends TestCase
{
    private const SANDBOX = 'http://sandbox:3000';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'workless.code_step.enabled' => true,
            'workless.code_step.sandbox_url' => self::SANDBOX,
            'workless.code_step.vm_fallback' => false,
        ]);
    }

    public function test_the_code_goes_to_the_sandbox_with_its_input_and_timeout(): void
    {
        Http::fake([
            self::SANDBOX.'/run' => Http::response([
                'success' => true,
                'result' => 4,
                'logs' => ['did 1+1'],
                'duration_ms' => 3,
            ]),
        ]);

        $result = (new CodeRunner)->run(['a' => 2], ['code' => 'return input.a * 2;', 'timeout' => 2500]);

        $this->assertTrue($result['success']);
        $this->assertSame(4, $result['result']);
        $this->assertSame(['did 1+1'], $result['logs']);
        $this->assertSame(3, $result['duration_ms'], 'the service owns its own duration');

        Http::assertSent(function (Request $request) {
            return $request->url() === self::SANDBOX.'/run'
                && $request['code'] === 'return input.a * 2;'
                && $request['input'] === ['a' => 2]
                && $request['timeout'] === 2500;
        });
    }

    public function test_the_runner_fills_the_duration_when_the_sandbox_omits_it(): void
    {
        Http::fake([
            self::SANDBOX.'/run' => Http::response(['success' => true, 'result' => null]),
        ]);

        $result = (new CodeRunner)->run([], ['code' => 'return 1;']);

        $this->assertTrue($result['success']);
        $this->assertArrayHasKey('duration_ms', $result);
        $this->assertIsInt($result['duration_ms']);
    }

    public function test_the_timeout_is_capped_before_it_reaches_the_sandbox(): void
    {
        Http::fake([
            self::SANDBOX.'/run' => Http::response(['success' => true, 'result' => 1]),
        ]);

        (new CodeRunner)->run([], ['code' => 'return 1;', 'timeout' => 999_999]);

        Http::assertSent(fn (Request $request) => $request['timeout'] === 30000);
    }

    public function test_an_unreachable_sandbox_says_so_and_names_the_address(): void
    {
        Http::fake([
            self::SANDBOX.'/run' => fn () => throw new ConnectionException('cURL error 7'),
        ]);

        $result = (new CodeRunner)->run([], ['code' => 'return 1;']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('sandbox is unreachable', $result['error']);
        $this->assertStringContainsString(self::SANDBOX, $result['error']);
    }

    public function test_a_sandbox_error_status_is_reported_with_the_code(): void
    {
        Http::fake([
            self::SANDBOX.'/run' => Http::response(['message' => 'boom'], 500),
        ]);

        $result = (new CodeRunner)->run([], ['code' => 'return 1;']);

        $this->assertFalse($result['success']);
        $this->assertSame('The code sandbox answered HTTP 500.', $result['error']);
    }

    public function test_a_body_without_a_success_key_is_not_a_result(): void
    {
        Http::fake([
            self::SANDBOX.'/run' => Http::response(['result' => 4]),
        ]);

        $result = (new CodeRunner)->run([], ['code' => 'return 1;']);

        $this->assertFalse($result['success']);
        $this->assertSame('The code sandbox returned a body that is not a result.', $result['error']);
    }
}
