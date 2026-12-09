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
use Illuminate\Support\Facades\DB;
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

        // A replay carries the root in a column, a copied step carries its
        // origin, and the payload is never consulted (#156).
        $execution->effect_scope = '3';
        $execution->input_data = ['_replayed_from' => 666];
        $step->source_step_id = 42;

        $this->assertSame('3:42:1', $ledger->keyFor($execution, $step, 1));
    }

    /**
     * The payload is written from the request: a webhook body or the `input` of
     * `/execute` can carry any key it likes. Before #156 the ledger read
     * `_replayed_from` from it, so the caller chose which claim its send wrote —
     * a replay of execution 3 would then skip a step that never ran for it.
     */
    public function test_a_spoofed_replayed_from_in_the_input_does_not_choose_the_claim(): void
    {
        $executionId = $this->postJson("/api/workflows/{$this->workflow->id}/execute", [
            'input' => ['_replayed_from' => 3, 'text' => 'hello'],
        ])->assertStatus(201)->json('data.id');

        $this->assertSame(1, SendingRunner::$calls);

        $key = (string) DB::table('effect_claims')->value('effect_key');

        $this->assertStringStartsWith($executionId.':', $key, 'the run owns its claim, whatever the payload says');

        // Compare the segment, not a substring: on Postgres the id is 203, and
        // "203:" contains "3:" — the naive assertion failed on CI only.
        $this->assertSame((string) $executionId, explode(':', $key)[0], 'a client value must not name the namespace');
    }

    /**
     * A `sub_workflow` step starts another execution. Before #155 that child
     * had its own namespace, so replaying the parent re-ran the whole child and
     * sent its mails again.
     */
    public function test_a_replayed_parent_does_not_re_send_the_effects_of_its_child(): void
    {
        $child = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'name' => 'Child',
            'status' => 'active',
        ]);

        Step::factory()->create([
            'workflow_id' => $child->id,
            'step_type' => 'fixture_send',
            'label' => 'Send from the child',
            'config' => [],
        ]);

        $parent = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'name' => 'Parent',
            'status' => 'active',
        ]);

        Step::factory()->create([
            'workflow_id' => $parent->id,
            'step_type' => 'sub_workflow',
            'label' => 'Call the child',
            'config' => ['workflow_id' => $child->id],
        ]);

        $parentId = $this->postJson("/api/workflows/{$parent->id}/execute")
            ->assertStatus(201)
            ->json('data.id');

        $this->assertSame(1, SendingRunner::$calls, 'the child sent once');

        $childExecution = Execution::query()->where('workflow_id', $child->id)->latest('id')->first();
        $this->assertNotNull($childExecution);
        $this->assertNotNull($childExecution->effect_scope, 'the child inherited the namespace of the calling step');
        $this->assertStringStartsWith((string) $parentId.':', (string) $childExecution->effect_scope);

        $this->postJson("/api/executions/{$parentId}/replay")->assertStatus(201);

        $this->assertSame(1, SendingRunner::$calls, 'replaying the parent must not re-send the child');

        // And the child stays replayable on its own: same namespace, same claim.
        $this->postJson("/api/executions/{$childExecution->id}/replay")->assertStatus(201);

        $this->assertSame(1, SendingRunner::$calls, 'replaying the child finds the same claim');
    }
}
