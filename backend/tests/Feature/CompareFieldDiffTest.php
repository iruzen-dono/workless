<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\ExecutionStepResult;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * "The output changed" is not an answer. The comparison has to say *which field*
 * moved — two 40-key objects side by side are two blobs to eyeball at 2am.
 *
 * The backend flattens both payloads into paths (`user.name`, `items[0].id`),
 * matches them, and reports changed / added / removed leaves, each value capped
 * to one readable scalar. These tests pin the addressing, the kinds, and the cap.
 */
class CompareFieldDiffTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Workflow $workflow;

    private Step $step;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);

        $this->workflow = Workflow::factory()->create([
            'workspace_id' => $this->workspace->id,
            'status' => 'active',
        ]);

        $this->step = Step::factory()->create([
            'workflow_id' => $this->workflow->id,
            'step_type' => 'http_request',
            'label' => 'Fetch quote',
        ]);
    }

    /**
     * @param  array<string, mixed>  $result
     */
    private function execution(string $status, array $result = []): Execution
    {
        $execution = Execution::factory()->create([
            'workflow_id' => $this->workflow->id,
            'triggered_by' => 'manual',
            'status' => $status,
            'started_at' => now()->subMinute(),
        ]);

        ExecutionStepResult::create(array_merge([
            'execution_id' => $execution->id,
            'step_id' => $this->step->id,
            'status' => 'completed',
            'input_data' => ['quote' => 'EURUSD'],
            'output_data' => ['ok' => true],
            'started_at' => now()->subMinute(),
            'completed_at' => now()->subSeconds(30),
            'attempt_number' => 1,
        ], $result));

        return $execution;
    }

    /**
     * @return array{0: array<string, mixed>, 1: array<string, mixed>}
     */
    private function compare(Execution $left, Execution $right): array
    {
        $data = $this->getJson("/api/executions/{$left->id}/compare?with={$right->id}")
            ->assertOk()
            ->json('data');

        $row = collect($data['steps'])->firstWhere('step_id', $this->step->id);

        return [$row, $data];
    }

    public function test_a_nested_change_names_the_leaf_not_the_object(): void
    {
        $broken = $this->execution('completed', [
            'output_data' => ['quote' => ['pair' => 'EURUSD', 'amount' => 12]],
        ]);
        $good = $this->execution('completed', [
            'output_data' => ['quote' => ['pair' => 'EURUSD', 'amount' => 13]],
        ]);

        [$row] = $this->compare($broken, $good);

        $this->assertNotNull($row['output'], 'the two outputs differ');
        $this->assertFalse($row['same_output']);

        $changes = $row['output']['changes'];

        $this->assertFalse($changes['truncated']);
        $this->assertCount(1, $changes['items'], 'only the leaf that moved, not its parent');

        $this->assertSame([
            'path' => 'quote.amount',
            'kind' => 'changed',
            'left' => '12',
            'right' => '13',
        ], $changes['items'][0]);
    }

    public function test_an_added_key_is_reported_as_added(): void
    {
        $left = $this->execution('completed', ['output_data' => ['ok' => true]]);
        $right = $this->execution('completed', ['output_data' => ['ok' => true, 'retry_after' => 30]]);

        [$row] = $this->compare($left, $right);

        $changes = $row['output']['changes'];

        $this->assertSame(1, count($changes['items']));
        $this->assertSame('retry_after', $changes['items'][0]['path']);
        $this->assertSame('added', $changes['items'][0]['kind']);
        $this->assertNull($changes['items'][0]['left']);
        $this->assertSame('30', $changes['items'][0]['right']);
    }

    public function test_a_removed_key_is_reported_as_removed(): void
    {
        $left = $this->execution('completed', ['output_data' => ['ok' => true, 'trace_id' => 'abc']]);
        $right = $this->execution('completed', ['output_data' => ['ok' => true]]);

        [$row] = $this->compare($left, $right);

        $item = $row['output']['changes']['items'][0];

        $this->assertSame('trace_id', $item['path']);
        $this->assertSame('removed', $item['kind']);
        $this->assertSame('abc', $item['left']);
        $this->assertNull($item['right']);
    }

    public function test_list_entries_are_addressed_with_brackets(): void
    {
        $left = $this->execution('completed', ['output_data' => ['items' => [['id' => 1, 'qty' => 2]]]]);
        $right = $this->execution('completed', ['output_data' => ['items' => [['id' => 1, 'qty' => 5]]]]);

        [$row] = $this->compare($left, $right);

        $this->assertSame('items[0].qty', $row['output']['changes']['items'][0]['path']);
    }

    public function test_an_empty_array_going_to_a_value_is_one_changed_field(): void
    {
        $left = $this->execution('completed', ['output_data' => ['tags' => []]]);
        $right = $this->execution('completed', ['output_data' => ['tags' => ['urgent']]]);

        [$row] = $this->compare($left, $right);

        $items = $row['output']['changes']['items'];

        // Same shape (both lists): the list is descended, so the new entry is
        // what moved. An empty list is not a leaf you can compare — its content
        // is.
        $this->assertCount(1, $items);
        $this->assertSame('tags[0]', $items[0]['path']);
        $this->assertSame('added', $items[0]['kind']);
        $this->assertSame('urgent', $items[0]['right']);
    }

    public function test_scalars_render_the_way_a_human_reads_them(): void
    {
        $left = $this->execution('completed', ['output_data' => [
            'ok' => true,
            'ratio' => 1.5,
            'nothing' => null,
        ]]);
        $right = $this->execution('completed', ['output_data' => [
            'ok' => false,
            'ratio' => 1.75,
            'nothing' => 'set',
        ]]);

        [$row] = $this->compare($left, $right);

        $byPath = collect($row['output']['changes']['items'])->keyBy('path');

        $this->assertSame('true', $byPath['ok']['left']);
        $this->assertSame('false', $byPath['ok']['right']);
        $this->assertSame('1.5', $byPath['ratio']['left']);
        $this->assertSame('null', $byPath['nothing']['left']);
        $this->assertSame('set', $byPath['nothing']['right'], 'null vs a string: the string is a leaf');
    }

    public function test_the_list_is_capped_and_says_so(): void
    {
        $left = ['field_0' => 0];
        $right = [];

        // 60 changed fields: more than the 50 the payload carries.
        for ($i = 0; $i < 60; $i++) {
            $right['field_'.$i] = $i + 1;
        }

        $leftExecution = $this->execution('completed', ['output_data' => $left + array_fill_keys(array_keys($right), 0)]);
        $rightExecution = $this->execution('completed', ['output_data' => $right]);

        [$row] = $this->compare($leftExecution, $rightExecution);

        $changes = $row['output']['changes'];

        $this->assertCount(50, $changes['items']);
        $this->assertTrue($changes['truncated'], 'a capped list has to admit it');
    }

    public function test_a_long_value_is_cut_with_an_ellipsis(): void
    {
        $left = $this->execution('completed', ['output_data' => ['body' => str_repeat('a', 40)]]);
        $right = $this->execution('completed', ['output_data' => ['body' => str_repeat('b', 200)]]);

        [$row] = $this->compare($left, $right);

        $right_value = $row['output']['changes']['items'][0]['right'];

        $this->assertSame(121, mb_strlen($right_value), '120 characters and the ellipsis');
        $this->assertStringEndsWith('…', $right_value);
    }

    public function test_identical_payloads_produce_no_payload_block_at_all(): void
    {
        $left = $this->execution('completed');
        $right = $this->execution('completed');

        [$row, $data] = $this->compare($left, $right);

        $this->assertTrue($row['same_input']);
        $this->assertTrue($row['same_output']);
        $this->assertNull($row['input']);
        $this->assertNull($row['output']);
        $this->assertNull($data['first_divergence']);
    }
}
