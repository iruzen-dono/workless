<?php

namespace Tests\Unit;

use App\Services\StepRunner\ApprovalRunner;
use App\Services\StepRunner\CodeRunner;
use App\Services\StepRunner\ConditionRunner;
use App\Services\StepRunner\DelayRunner;
use App\Services\StepRunner\ErrorHandlerRunner;
use App\Services\StepRunner\LoopRunner;
use App\Services\StepRunner\StepRunnerInterface;
use App\Services\StepRunner\StepRunnerService;
use App\Services\StepRunner\TransformRunner;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class StepRunnerTest extends TestCase
{
    private StepRunnerService $stepRunnerService;

    protected function setUp(): void
    {
        parent::setUp();
        $this->stepRunnerService = new StepRunnerService;
    }

    public function test_condition_runner_equal(): void
    {
        $runner = new ConditionRunner;
        $config = [
            'field' => 'data.status',
            'operator' => '==',
            'value' => 'active',
        ];
        $input = ['data' => ['status' => 'active']];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertTrue($result['result']);
    }

    public function test_condition_runner_not_equal(): void
    {
        $runner = new ConditionRunner;
        $config = [
            'field' => 'data.status',
            'operator' => '!=',
            'value' => 'inactive',
        ];
        $input = ['data' => ['status' => 'active']];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertTrue($result['result']);
    }

    public function test_condition_runner_no_match(): void
    {
        $runner = new ConditionRunner;
        $config = [
            'field' => 'data.status',
            'operator' => '==',
            'value' => 'inactive',
        ];
        $input = ['data' => ['status' => 'active']];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertFalse($result['result']);
    }

    public function test_delay_runner_returns_correct_seconds(): void
    {
        $runner = new DelayRunner;
        $config = ['delay_seconds' => 0]; // test with 0 to avoid sleeping
        $input = [];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertEquals(0, $result['delayed_seconds']);
    }

    public function test_delay_runner_defaults_to_zero(): void
    {
        $runner = new DelayRunner;
        $config = [];
        $input = [];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertEquals(0, $result['delayed_seconds']);
    }

    public function test_transform_runner_json_path(): void
    {
        $runner = new TransformRunner;
        $config = [
            'operation' => 'json_path',
            'source_field' => 'user.name',
        ];
        $input = ['user' => ['name' => 'Alice']];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertEquals('Alice', $result['result']);
    }

    public function test_transform_runner_format(): void
    {
        $runner = new TransformRunner;
        $config = [
            'operation' => 'format',
            'template' => 'Hello {{name}}!',
        ];
        $input = ['name' => 'World'];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertEquals('Hello World!', $result['result']);
    }

    public function test_error_handler_catches_error(): void
    {
        $runner = new ErrorHandlerRunner;
        $input = ['_error' => ['message' => 'Something went wrong', 'step_label' => 'HTTP Step', 'step_type' => 'http_request']];

        $result = $runner->run($input, $config = []);
        $this->assertTrue($result['success']);
        $this->assertTrue($result['data']['caught_error']);
        $this->assertEquals('Something went wrong', $result['data']['error_message']);
    }

    public function test_approval_runner_requires_approval(): void
    {
        $runner = new ApprovalRunner;
        $config = [
            'message' => 'Approve this step?',
            'approval_options' => 'single',
        ];
        $input = [];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['approval_required']);
        $this->assertEquals('Approve this step?', $result['approval_message']);
    }

    public function test_loop_runner_continues_within_max(): void
    {
        $runner = new LoopRunner;
        $config = ['max_iterations' => 3];
        $input = ['_loop_iteration' => 1];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertFalse($result['loop_complete']);
        $this->assertEquals(1, $result['data']['_loop_iteration']);
    }

    public function test_loop_runner_completes_at_max(): void
    {
        $runner = new LoopRunner;
        $config = ['max_iterations' => 3];
        $input = ['_loop_iteration' => 4];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertTrue($result['loop_complete']);
        $this->assertEquals('max_iterations', $result['data']['_loop_exit_reason']);
    }

    public function test_loop_runner_condition_met(): void
    {
        $runner = new LoopRunner;
        $config = [
            'max_iterations' => 10,
            'condition_field' => 'status',
            'condition_operator' => '==',
            'condition_value' => 'done',
        ];
        $input = ['_loop_iteration' => 3, 'status' => 'done'];

        $result = $runner->run($input, $config);
        $this->assertTrue($result['success']);
        $this->assertTrue($result['loop_complete']);
        $this->assertEquals('condition_met', $result['data']['_loop_exit_reason']);
    }

    public function test_step_runner_service_throws_for_unknown_type(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        $this->stepRunnerService->run('nonexistent_type', [], []);
    }

    public function test_step_runner_service_registers_new_runner(): void
    {
        $mockRunner = new class implements StepRunnerInterface
        {
            public function run(array $input, array $config): array
            {
                return ['success' => true, 'custom' => true];
            }
        };

        $this->stepRunnerService->register('custom_type', $mockRunner);
        $result = $this->stepRunnerService->run('custom_type', [], []);

        $this->assertTrue($result['success']);
        $this->assertTrue($result['custom']);
    }

    public function test_the_code_step_is_disabled_by_default(): void
    {
        // No config override: the shipped default must be "off", because the
        // sandbox is a vm context, not a security boundary.
        $runner = new CodeRunner;
        $result = $runner->run([], ['code' => 'return 1 + 1;']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('disabled', $result['error']);
        $this->assertStringContainsString('WORKLESS_CODE_STEP_ENABLED', $result['error']);
    }

    public function test_code_runner_requires_code(): void
    {
        config(['workless.code_step.enabled' => true]);

        $runner = new CodeRunner;
        $result = $runner->run([], []);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('No code', $result['error']);
    }

    public function test_code_runner_refuses_without_a_sandbox_service_or_an_explicit_vm_fallback(): void
    {
        // Enabled, no sandbox URL, no fallback accepted: refuse. The assert
        // runs before the node binary is looked at, so this passes on a host
        // without Node too.
        config([
            'workless.code_step.enabled' => true,
            'workless.code_step.sandbox_url' => '',
            'workless.code_step.vm_fallback' => false,
        ]);

        $runner = new CodeRunner;
        $result = $runner->run([], ['code' => 'return 1 + 1;']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('WORKLESS_SANDBOX_URL', $result['error']);
        $this->assertStringContainsString('WORKLESS_CODE_STEP_VM_FALLBACK', $result['error']);
    }

    public function test_code_runner_executes_javascript(): void
    {
        config([
            'workless.code_step.enabled' => true,
            'workless.code_step.vm_fallback' => true,
        ]);

        $node = config('workless.node_path', 'node');
        $version = trim((string) shell_exec(escapeshellarg($node).' -v 2>/dev/null'));
        if ($version === '') {
            $this->markTestSkipped($node.' binary not available on this host');
        }

        $runner = new CodeRunner;
        $result = $runner->run([], ['code' => 'return 1 + 1;']);

        $this->assertTrue($result['success']);
        $this->assertSame(2, $result['data']);
    }

    public function test_code_runner_posts_to_the_sandbox_service_when_one_is_configured(): void
    {
        config([
            'workless.code_step.enabled' => true,
            'workless.code_step.sandbox_url' => 'http://sandbox:3000',
        ]);

        Http::fake([
            'sandbox:3000/run' => Http::response(['success' => true, 'data' => 4, 'duration_ms' => 3]),
        ]);

        $runner = new CodeRunner;
        $result = $runner->run(['a' => 1], ['code' => 'return input.a + 3;']);

        $this->assertTrue($result['success']);
        $this->assertSame(4, $result['data']);

        Http::assertSent(function ($request) {
            return $request->url() === 'http://sandbox:3000/run'
                && $request['code'] === 'return input.a + 3;'
                && $request['input'] === ['a' => 1]
                && $request['timeout'] === 5000;
        });
    }

    public function test_code_runner_says_when_the_sandbox_is_unreachable(): void
    {
        config([
            'workless.code_step.enabled' => true,
            'workless.code_step.sandbox_url' => 'http://sandbox:3000',
        ]);

        Http::fake([
            'sandbox:3000/run' => function () {
                throw new ConnectionException('Connection refused');
            },
        ]);

        $runner = new CodeRunner;
        $result = $runner->run([], ['code' => 'return 1;']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('unreachable', $result['error']);
        $this->assertStringContainsString('sandbox', $result['error']);
    }

    public function test_code_runner_reports_a_sandbox_error_status(): void
    {
        config([
            'workless.code_step.enabled' => true,
            'workless.code_step.sandbox_url' => 'http://sandbox:3000',
        ]);

        Http::fake([
            'sandbox:3000/run' => Http::response(['success' => false, 'error' => 'boom'], 500),
        ]);

        $runner = new CodeRunner;
        $result = $runner->run([], ['code' => 'return 1;']);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('HTTP 500', $result['error']);
    }

    public function test_every_operator_the_panel_offers_is_one_the_runner_reads(): void
    {
        $runner = new ConditionRunner;
        $panel = collect($runner->describe())->firstWhere('key', 'operator')['options'];
        $offered = array_column($panel, 'value');

        // A case that must come out true, per offered operator.
        $truthy = [
            '==' => ['hello', 'hello'],
            '!=' => ['hello', 'bye'],
            '>' => [5, 4],
            '>=' => [5, 5],
            '<' => [4, 5],
            '<=' => [5, 5],
            'contains' => ['hello', 'ell'],
            'not_contains' => ['hello', 'xyz'],
            'starts_with' => ['hello', 'he'],
            'ends_with' => ['hello', 'lo'],
            'is_empty' => ['', ''],
            'is_not_empty' => ['x', ''],
        ];

        foreach ($offered as $operator) {
            $this->assertArrayHasKey($operator, $truthy, "operator {$operator} is offered but has no test case");
            [$actual, $value] = $truthy[$operator];

            $result = $runner->run(['v' => $actual], ['field' => 'v', 'operator' => $operator, 'value' => $value]);

            $this->assertTrue($result['result'], "operator {$operator} is offered by the panel but returned false on a true case");
        }
    }

    public function test_the_loop_offers_the_operators_it_and_the_condition_step_read(): void
    {
        $loop = new LoopRunner;
        $panel = collect($loop->describe())->firstWhere('key', 'condition_operator')['options'];
        $offered = array_values(array_filter(array_column($panel, 'value'), fn ($v) => $v !== ''));

        $conditionPanel = collect((new ConditionRunner)->describe())->firstWhere('key', 'operator')['options'];

        $this->assertSame(
            array_column($conditionPanel, 'value'),
            $offered,
            'the loop select and the condition select are the same list'
        );
        $this->assertContains('>=', $offered);
        $this->assertContains('<=', $offered);

        // And the runner reads the operator the select used to hide.
        $result = $loop->run(
            ['_loop_iteration' => 2, 'status' => 600],
            ['condition_field' => 'status', 'condition_operator' => '>=', 'condition_value' => '500']
        );

        $this->assertTrue($result['loop_complete']);
        $this->assertSame('condition_met', $result['data']['_loop_exit_reason']);
    }
}
