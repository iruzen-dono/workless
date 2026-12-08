<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use App\Services\Effects\EffectLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Fixtures\SendingRunner;
use Tests\TestCase;

/**
 * A replay re-runs the steps, and some of them leave the machine.
 *
 * `SendingRunner` counts what it sends, so these tests answer the only question
 * that matters: did the second run sent it again?
 */
class EffectClaimTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workflow $workflow;

    protected function setUp(): void
    {
        parent::setUp();

        SendingRunner::reset();
        config(['workless.steps' => ['fixture_send' => SendingRunner::class]]);

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);

        Sanctum::actingAs($user);

        $this->workflow = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'name' => 'Sends once',
            'status' => 'active',
        ]);

        Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'fixture_send',
            'label' => 'Send',
            'config' => [],
        ]);
    }

    private function execute(): Execution
    {
        $id = $this->postJson("/api/workflows/{$this->workflow->id}/execute")
            ->assertStatus(201)
            ->json('data.id');

        return Execution::findOrFail($id);
    }

    public function test_a_replay_does_not_send_what_the_source_already_sent(): void
    {
        $source = $this->execute();

        $this->assertSame('completed', $source->fresh()->status);
        $this->assertSame(1, SendingRunner::$calls);

        $replayedId = $this->postJson("/api/executions/{$source->id}/replay")
            ->assertStatus(201)
            ->json('data.id');

        $replayed = Execution::findOrFail($replayedId);

        $this->assertSame('completed', $replayed->fresh()->status);
        $this->assertSame(1, SendingRunner::$calls, 'the replay must not send a second time');

        // The skip is visible, with the reason and the key: an operator reading
        // the run must know why nothing left the machine.
        $skipped = $replayed->executionStepResults()->where('status', 'skipped')->first();

        $this->assertNotNull($skipped, 'the step is skipped, not silently completed');
        $this->assertStringContainsString('execution #'.$source->id, (string) $skipped->output_data['reason']);
        $this->assertStringContainsString('key '.$source->id.':', (string) $skipped->output_data['reason']);
    }

    public function test_a_replay_sends_again_when_the_first_run_failed(): void
    {
        SendingRunner::$refuse = true;
        $source = $this->execute();

        $this->assertSame('failed', $source->fresh()->status);
        $this->assertSame(1, SendingRunner::$calls, 'the attempt happened and failed');

        // A claim is written after a success, so a failure leaves nothing behind:
        // the replay has to try again.
        SendingRunner::$refuse = false;

        $this->postJson("/api/executions/{$source->id}/replay")->assertStatus(201);

        $this->assertSame(2, SendingRunner::$calls, 'the replay must send: nothing succeeded before');
    }

    public function test_a_second_run_of_the_workflow_is_not_a_replay(): void
    {
        $this->execute();
        $this->execute();

        // Two executions, two effects: the ledger is per run, not a global dedupe.
        $this->assertSame(2, SendingRunner::$calls);
    }

    public function test_the_key_is_the_root_execution_the_step_and_the_pass(): void
    {
        $ledger = app(EffectLedger::class);

        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'input_data' => [],
        ]);
        // Not through the factory: `id` is not fillable, and the key reads it.
        $step = new Step;
        $step->id = 7;

        $this->assertSame($execution->id.':7:1', $ledger->keyFor($execution, $step, 1));
        $this->assertNotSame(
            $ledger->keyFor($execution, $step, 1),
            $ledger->keyFor($execution, $step, 2),
            'each pass of a loop is its own effect'
        );

        // A replay carries the root, and a copied step carries its origin.
        $execution->input_data = ['_replayed_from' => 3];
        $step->source_step_id = 42;

        $this->assertSame('3:42:1', $ledger->keyFor($execution, $step, 1));
    }
}
