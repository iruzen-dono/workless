<?php

namespace App\Services;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\Step;
use App\Models\Workflow;
use Illuminate\Support\Facades\DB;

/**
 * Re-runs an execution with the definition it actually ran.
 *
 * `POST /executions/{id}/retry` restarts the *current* graph from the failed
 * step. That is the wrong tool when the graph has changed since: the point of a
 * replay is to prove the old run again, unchanged.
 *
 * The engine executes live steps, so a pinned definition cannot be handed to the
 * dispatcher directly. Instead the definition is materialised into a throwaway
 * workflow in the same workspace (marked `draft`, named after the source), and
 * the new execution runs on it. Same steps, same configs, same edges, same
 * inputs — a different copy of the graph.
 */
final class ExecutionReplay
{
    public function replay(Execution $source): Execution
    {
        $version = $source->workflowVersion;

        if (! $version) {
            throw new \RuntimeException('This execution has no pinned definition to replay.');
        }

        $definition = $version->definition ?? [];
        $steps = $definition['steps'] ?? [];
        $connections = $definition['connections'] ?? [];

        if ($steps === []) {
            throw new \RuntimeException('The pinned definition has no step to replay.');
        }

        return DB::transaction(function () use ($source, $version, $steps, $connections) {
            $source->loadMissing('workflow');

            $copy = Workflow::create([
                'workspace_id' => $source->workflow->workspace_id,
                'name' => mb_substr($source->workflow->name.' — replay #'.$source->id, 0, 255),
                'description' => 'Replay of execution #'.$source->id.' with the definition of version '.$version->version_number.'.',
                'status' => 'draft',
            ]);

            // Old step id => new step id, so the edges can be rebuilt.
            $map = [];

            foreach ($steps as $position => $step) {
                $created = Step::create([
                    'workflow_id' => $copy->id,
                    // The step this copy was made from, in the root workflow: the
                    // effect ledger keys on it, so a replay recognizes what its
                    // source already sent. `source_step_id` is carried along the
                    // chain, so a replay of a replay lands on the same origin.
                    'source_step_id' => $step['source_step_id'] ?? $step['id'] ?? null,
                    'step_type' => $step['step_type'] ?? 'http_request',
                    'label' => $step['label'] ?? ($step['step_type'] ?? 'Step'),
                    'config' => $step['config'] ?? [],
                    'position_x' => $step['position_x'] ?? 120 + ($position * 240),
                    'position_y' => $step['position_y'] ?? 160,
                ]);

                if (isset($step['id'])) {
                    $map[$step['id']] = $created->id;
                }
            }

            foreach ($connections as $connection) {
                $from = $map[$connection['source_step_id'] ?? null] ?? null;
                $to = $map[$connection['target_step_id'] ?? null] ?? null;

                if ($from === null || $to === null) {
                    continue;
                }

                $copy->stepConnections()->create([
                    'source_step_id' => $from,
                    'target_step_id' => $to,
                    'source_port' => $connection['source_port'] ?? 'success',
                    'target_port' => $connection['target_port'] ?? 'input',
                    'condition_expression' => $connection['condition_expression'] ?? null,
                    'type' => $connection['type'] ?? 'success',
                ]);
            }

            $input = is_array($source->input_data) ? $source->input_data : [];
            // The root, not the immediate parent: the effect ledger reads this
            // to keep a replay of a replay on the same keys as the first run.
            $input['_replayed_from'] = (int) ($source->input_data['_replayed_from'] ?? $source->id);
            $input['_replayed_version'] = $version->version_number;

            // The copy gets its own snapshot of the replayed graph, so the new
            // execution cites a version of its own workflow whose definition is
            // byte-for-byte the one that ran the first time.
            $copyVersion = app(WorkflowSnapshot::class)->pin($copy);

            $execution = Execution::create([
                'workflow_id' => $copy->id,
                'workflow_version_id' => $copyVersion?->id,
                'triggered_by' => 'manual',
                'status' => 'pending',
                'input_data' => $input,
                // The copy sends nothing new: its effects belong to the namespace
                // of the run it reproduces. A column, not `_replayed_from` — the
                // payload is written from the request (#156).
                'effect_scope' => $source->effect_scope ?: (string) $source->id,
            ]);

            DispatcherJob::dispatch($execution)->onQueue('default');

            return $execution;
        });
    }
}
