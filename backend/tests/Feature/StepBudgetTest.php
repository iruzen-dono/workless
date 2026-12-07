<?php

namespace Tests\Feature;

use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use App\Services\StepRunner\HttpRequestRunner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A step may not ask the worker for more time than the worker has.
 *
 * `docker-compose.yml` gives the queue worker 600 s. A `delay` of 900 s, or an
 * `http_request` with a 900 s timeout, is killed between the two: the run ends
 * with a signal message that names neither the field nor the number. The fix is
 * to refuse it where it is written, and to refuse it again in the runner, since
 * a workflow can arrive through an import or predate this rule.
 */
class StepBudgetTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workflow $workflow;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);

        $this->admin = User::factory()->create();
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $this->admin->id,
            'role' => 'admin',
        ]);

        $this->workflow = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'status' => 'active',
        ]);

        Sanctum::actingAs($this->admin);
    }

    public function test_a_delay_longer_than_the_maximum_is_refused_at_write_time(): void
    {
        $over = (int) config('workless.delay_max_seconds') + 1;

        $response = $this->postJson("/api/workflows/{$this->workflow->id}/steps", [
            'step_type' => 'delay',
            'config' => ['delay_seconds' => $over],
        ]);

        $response->assertStatus(422);

        $message = (string) $response->json('errors.config.0');
        $this->assertStringContainsString((string) $over, $message);
        $this->assertStringContainsString((string) config('workless.delay_max_seconds'), $message);
        $this->assertStringContainsString('delay_seconds', $message);

        $this->assertSame(0, $this->workflow->steps()->count());
    }

    public function test_a_delay_inside_the_budget_is_accepted(): void
    {
        $this->postJson("/api/workflows/{$this->workflow->id}/steps", [
            'step_type' => 'delay',
            'config' => ['delay_seconds' => 30],
        ])->assertStatus(201);

        $this->assertSame(1, $this->workflow->steps()->count());
    }

    /**
     * The old 540 s ceiling was a workaround: the worker could not hold a longer
     * wait. A delay is now parked and re-queued, so two hours is a legitimate
     * request — and it is what #128 was about.
     */
    public function test_a_two_hour_delay_is_accepted_now_that_it_is_parked(): void
    {
        $this->postJson("/api/workflows/{$this->workflow->id}/steps", [
            'step_type' => 'delay',
            'config' => ['delay_seconds' => 7200],
        ])->assertStatus(201);
    }

    public function test_the_maximum_follows_the_configuration(): void
    {
        config(['workless.delay_max_seconds' => 120]);

        $this->postJson("/api/workflows/{$this->workflow->id}/steps", [
            'step_type' => 'delay',
            'config' => ['delay_seconds' => 130],
        ])->assertStatus(422);

        $this->postJson("/api/workflows/{$this->workflow->id}/steps", [
            'step_type' => 'delay',
            'config' => ['delay_seconds' => 100],
        ])->assertStatus(201);
    }

    public function test_an_http_timeout_over_the_budget_is_refused(): void
    {
        $response = $this->postJson("/api/workflows/{$this->workflow->id}/steps", [
            'step_type' => 'http_request',
            'config' => ['url' => 'https://example.com/health', 'timeout' => 900],
        ]);

        $response->assertStatus(422);
        $this->assertStringContainsString('timeout', (string) $response->json('errors.config.0'));
    }

    public function test_updating_a_step_to_an_over_maximum_delay_is_refused(): void
    {
        $step = Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'delay',
            'config' => ['delay_seconds' => 10],
        ]);

        $this->patchJson("/api/workflows/{$this->workflow->id}/steps/{$step->id}", [
            'config' => ['delay_seconds' => (int) config('workless.delay_max_seconds') + 1],
        ])->assertStatus(422);

        $this->assertSame(['delay_seconds' => 10], $step->fresh()->config);
    }

    public function test_an_import_with_an_over_maximum_step_creates_nothing(): void
    {
        $before = Workflow::count();

        $response = $this->postJson('/api/workflows/import', [
            'name' => 'Too patient',
            'steps' => [
                ['step_type' => 'delay', 'config' => ['delay_seconds' => (int) config('workless.delay_max_seconds') + 1]],
            ],
            'connections' => [],
        ]);

        $response->assertStatus(422);
        $this->assertSame($before, Workflow::count());
        $this->assertStringContainsString('steps.0.config', (string) array_key_first($response->json('errors')));
    }

    public function test_the_http_runner_refuses_before_sending_anything(): void
    {
        Http::preventStrayRequests();

        $result = (new HttpRequestRunner)->run([], [
            'url' => 'https://example.com/health',
            'timeout' => 3600,
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('timeout', $result['error']);
    }

    public function test_the_cli_validator_answers_the_same_sentence(): void
    {
        $over = (int) config('workless.delay_max_seconds') + 1;

        $path = tempnam(sys_get_temp_dir(), 'workless-').'.json';
        file_put_contents($path, json_encode([
            'steps' => [
                ['step_type' => 'delay', 'config' => ['delay_seconds' => $over]],
            ],
            'connections' => [],
        ]));

        try {
            $this->artisan('workless:validate', ['file' => $path])
                ->expectsOutputToContain((string) config('workless.delay_max_seconds'))
                ->assertExitCode(1);
        } finally {
            @unlink($path);
        }
    }
}
