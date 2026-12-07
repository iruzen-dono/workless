<?php

namespace Tests\Feature;

use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use App\Services\StepRunner\DescribesConfig;
use App\Services\StepRunner\StepRunnerInterface;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use InvalidArgumentException;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A runner declared in `config/workless.php` must be indistinguishable from a
 * built-in one: runnable, valid on a workflow, and visible through the API.
 *
 * This is the difference between "the vision promises plugins" and "a class
 * registered in a config array actually executes tonight".
 */
class ConfiguredStepTypeTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_configured_runner_is_instantiated_and_runs(): void
    {
        config(['workless.steps' => ['echo_test' => FixtureEchoRunner::class]]);

        $service = app(StepRunnerService::class);

        $this->assertContains('echo_test', $service->types());
        $this->assertNotContains('echo_test', $service->builtInTypes());

        $result = $service->run('echo_test', ['name' => 'workless'], ['prefix' => 'hi ']);

        $this->assertTrue($result['success']);
        $this->assertSame('hi workless', $result['output']);
    }

    public function test_a_configured_runner_can_override_a_built_in_type(): void
    {
        config(['workless.steps' => ['delay' => FixtureEchoRunner::class]]);

        $service = app(StepRunnerService::class);
        $delayEntries = array_filter($service->types(), fn (string $type) => $type === 'delay');

        $this->assertCount(1, $delayEntries, 'the type is listed once, not twice');

        // The configured runner replaced the built-in one: `delay` now echoes
        // instead of waiting, which no built-in delay would do with this config.
        $result = $service->run('delay', ['name' => 'x'], []);
        $this->assertSame('x', $result['output']);
    }

    public function test_a_class_that_is_not_a_runner_fails_loudly(): void
    {
        config(['workless.steps' => ['broken' => NotARunner::class]]);

        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('does not implement');

        app(StepRunnerService::class)->types();
    }

    public function test_a_configured_type_is_accepted_when_creating_a_step(): void
    {
        config(['workless.steps' => ['echo_test' => FixtureEchoRunner::class]]);

        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);

        $workflow = Workflow::factory()->create([
            'workspace_id' => $workspace->id,
            'status' => 'active',
        ]);

        $this->postJson("/api/workflows/{$workflow->id}/steps", [
            'label' => 'Echo',
            'step_type' => 'echo_test',
            'config' => ['prefix' => 'p '],
        ])->assertCreated();

        $this->postJson("/api/workflows/{$workflow->id}/steps", [
            'label' => 'Typo',
            'step_type' => 'echo_tst',
            'config' => [],
        ])->assertStatus(422);
    }

    public function test_the_api_reports_which_types_are_custom(): void
    {
        config(['workless.steps' => ['echo_test' => FixtureEchoRunner::class]]);

        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);

        $response = $this->getJson('/api/steps/types')->assertOk();

        $data = collect($response->json('data'));
        $echo = $data->firstWhere('type', 'echo_test');

        $this->assertNotNull($echo);
        $this->assertFalse($echo['built_in']);
        $this->assertTrue($data->firstWhere('type', 'http_request')['built_in']);
        $this->assertSame(1, $response->json('meta.custom'));

        // The runner describes its own config, so the panel can render a form.
        $this->assertSame([[
            'key' => 'prefix',
            'label' => 'Prefix',
            'type' => 'text',
            'required' => false,
            'placeholder' => 'hello ',
            'help' => 'Prepended to the input name.',
        ]], $echo['fields']);

        // A runner that says nothing still works; its node is raw JSON.
        $this->assertSame([], $data->firstWhere('type', 'database_query')['fields']);
    }

    public function test_a_malformed_field_is_dropped_instead_of_rendered(): void
    {
        config(['workless.steps' => ['broken_fields' => FixtureBadFieldsRunner::class]]);

        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);

        $data = collect($this->getJson('/api/steps/types')->assertOk()->json('data'));
        $fields = $data->firstWhere('type', 'broken_fields')['fields'];

        // The field without a key is dropped; an unknown widget falls back to
        // text; a select whose options are all invalid is a text input too —
        // an empty dropdown would look usable and accept nothing.
        $this->assertSame(['weird', 'amount', 'other'], array_column($fields, 'key'));
        $this->assertSame('text', $fields[0]['type']);
        $this->assertSame('number', $fields[1]['type']);
        $this->assertTrue($fields[1]['required']);
        $this->assertSame('text', $fields[2]['type']);
        $this->assertArrayNotHasKey('options', $fields[2]);
    }
}

/** A minimal runner: concatenates a prefix with an input field. */
class FixtureEchoRunner implements DescribesConfig, StepRunnerInterface
{
    public function describe(): array
    {
        return [
            [
                'key' => 'prefix',
                'label' => 'Prefix',
                'type' => 'text',
                'placeholder' => 'hello ',
                'help' => 'Prepended to the input name.',
            ],
        ];
    }

    public function run(array $input, array $config): array
    {
        return [
            'success' => true,
            'output' => ($config['prefix'] ?? '').($input['name'] ?? ''),
        ];
    }
}

/** Describes configuration badly on purpose. */
class FixtureBadFieldsRunner implements DescribesConfig, StepRunnerInterface
{
    public function describe(): array
    {
        return [
            ['label' => 'no key at all'],
            ['key' => 'weird', 'type' => 'colourpicker'],
            ['key' => 'amount', 'type' => 'number', 'required' => true, 'options' => 'not-a-list'],
            ['key' => 'other', 'type' => 'select', 'options' => [['value' => 'a'], 'junk']],
        ];
    }

    public function run(array $input, array $config): array
    {
        return ['success' => true];
    }
}

/** Registered by mistake in one test: it is not a step runner. */
class NotARunner
{
    public function run(array $input, array $config): array
    {
        return [];
    }
}
