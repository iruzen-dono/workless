<?php

namespace Tests\Feature;

use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The agent step is the seam where Workless calls an agent. What matters here is
 * not that a model answers, but that the call is bounded: off unless allowed, an
 * argv rather than a shell string, a stripped environment, a timeout that kills.
 *
 * The "agent" is a PHP script in tests/Fixtures that reads the arguments it is
 * given — so a passing test also proves the prompt travelled as an argument.
 */
class AgentStepTest extends TestCase
{
    use RefreshDatabase;

    private function useFakeAgent(): void
    {
        $script = base_path('tests/Fixtures/fake-agent.php');

        config([
            'workless.agent.enabled' => true,
            'workless.agent.binary' => PHP_BINARY.' '.$script,
        ]);
    }

    public function test_it_refuses_to_run_when_the_instance_says_no(): void
    {
        config(['workless.agent.enabled' => false]);

        $result = app(StepRunnerService::class)->run('agent', [], ['prompt' => 'do something']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('WORKLESS_AGENT_ENABLED', $result['error']);
    }

    public function test_it_passes_the_prompt_as_an_argument_not_a_shell_string(): void
    {
        $this->useFakeAgent();

        // A prompt full of shell metacharacters: if anything went through a
        // shell, this either breaks or executes something.
        $prompt = 'summarise; touch /tmp/pwned && echo "done" | cat';

        $result = app(StepRunnerService::class)->run('agent', [], ['prompt' => $prompt]);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertSame('ANSWER:'.$prompt, $result['text']);
        $this->assertSame(0, $result['exit_code']);
        $this->assertSame('cli', $result['transport']);
        $this->assertFileDoesNotExist('/tmp/pwned');
    }

    public function test_it_reports_the_exit_code_and_the_message_of_the_agent(): void
    {
        $this->useFakeAgent();

        $result = app(StepRunnerService::class)->run('agent', [], [
            'prompt' => 'noop',
            'model' => 'fail',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('code 3', $result['error']);
        $this->assertStringContainsString('fake agent exploded', $result['error']);
    }

    public function test_it_stops_an_agent_that_never_answers(): void
    {
        $this->useFakeAgent();

        $started = microtime(true);

        $result = app(StepRunnerService::class)->run('agent', [], [
            'prompt' => 'noop',
            'model' => 'slow',
            'timeout' => 1,
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('within 1s', $result['error']);
        $this->assertLessThan(4, microtime(true) - $started, 'the process was killed, not awaited');
    }

    public function test_it_needs_a_prompt(): void
    {
        $this->useFakeAgent();

        $result = app(StepRunnerService::class)->run('agent', [], ['prompt' => '   ']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('needs a prompt', $result['error']);
    }

    public function test_it_follows_the_instance_transport_when_the_step_says_nothing(): void
    {
        config([
            'workless.agent.enabled' => true,
            'workless.http.allow_private' => true, // the fake endpoint is not public
            'workless.agent.provider' => 'openai-compatible',
            'workless.agent.base_url' => 'http://agent.test/v1',
        ]);

        Http::fake([
            'agent.test/*' => Http::response([
                'choices' => [['message' => ['content' => 'from the endpoint']]],
            ]),
        ]);

        $result = app(StepRunnerService::class)->run('agent', [], ['prompt' => 'do it']);

        $this->assertTrue($result['success']);
        $this->assertSame('from the endpoint', $result['text']);
        $this->assertSame('http', $result['transport']);
    }

    public function test_it_does_not_invent_a_model_name(): void
    {
        $this->useFakeAgent();
        config(['workless.agent.model' => null]);

        $result = app(StepRunnerService::class)->run('agent', [], ['prompt' => 'go [emit:argv]']);

        $this->assertTrue($result['success'], $result['error'] ?? '');
        $this->assertStringContainsString('"-z"', $result['text']);
        $this->assertStringNotContainsString('"-m"', $result['text'], 'no model was configured, so no -m');
    }

    public function test_it_reports_what_the_agent_printed_when_it_fails(): void
    {
        $this->useFakeAgent();

        $result = app(StepRunnerService::class)->run('agent', [], [
            'prompt' => 'noop',
            'model' => 'stdout-fail',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('code 2', $result['error']);
        $this->assertStringContainsString("isn't available", $result['error'], 'stdout must reach the error message');
    }

    public function test_it_describes_its_configuration(): void
    {
        $fields = app(StepRunnerService::class)->describe('agent');
        $keys = array_column($fields, 'key');

        $this->assertContains('provider', $keys);
        $this->assertContains('prompt', $keys);
        $this->assertContains('base_url', $keys);
    }

    public function test_the_http_transport_refuses_without_a_base_url(): void
    {
        config(['workless.agent.enabled' => true]);

        $result = app(StepRunnerService::class)->run('agent', [], [
            'prompt' => 'noop',
            'provider' => 'openai-compatible',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('base_url', $result['error']);
    }

    public function test_the_http_transport_refuses_a_private_endpoint_without_the_opt_in(): void
    {
        config(['workless.agent.enabled' => true]);

        $result = app(StepRunnerService::class)->run('agent', [], [
            'prompt' => 'noop',
            'provider' => 'openai-compatible',
            'base_url' => 'http://127.0.0.1:8765/v1',
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('private or reserved', $result['error']);
        $this->assertStringContainsString('WORKLESS_HTTP_ALLOW_PRIVATE', $result['error']);
    }
}
