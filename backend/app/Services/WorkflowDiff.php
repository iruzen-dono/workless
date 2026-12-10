<?php

namespace App\Services;

/**
 * The difference between two pinned definitions.
 *
 * A version snapshot is the graph at a moment: `steps` and `connections`. Two
 * questions follow an incident, and they are not the same one: "these two runs
 * diverged, where?" (`GET /executions/{id}/compare`) and "what changed in the
 * definition since the version that run used?" (here). This service answers the
 * second, field by field, for a reader who is not going to open two JSON files.
 *
 * Positions are deliberately ignored: moving a node on the canvas does not
 * change what the workflow does, and a diff that shouts about it teaches people
 * to close the diff.
 */
final class WorkflowDiff
{
    /**
     * @param  array<string, mixed>  $from
     * @param  array<string, mixed>  $to
     * @return array{
     *     steps: array{added: list<array<string, mixed>>, removed: list<array<string, mixed>>, changed: list<array<string, mixed>>},
     *     connections: array{added: list<array<string, mixed>>, removed: list<array<string, mixed>>},
     *     summary: array{steps_added: int, steps_removed: int, steps_changed: int, connections_added: int, connections_removed: int}
     * }
     */
    public function between(array $from, array $to): array
    {
        $fromSteps = $this->indexById($from['steps'] ?? []);
        $toSteps = $this->indexById($to['steps'] ?? []);

        $added = [];
        $removed = [];
        $changed = [];

        foreach ($toSteps as $id => $step) {
            if (! array_key_exists($id, $fromSteps)) {
                $added[] = $this->stepHead($step, $id);
            }
        }

        foreach ($fromSteps as $id => $step) {
            if (! array_key_exists($id, $toSteps)) {
                $removed[] = $this->stepHead($step, $id);
            }
        }

        foreach (array_intersect_key($toSteps, $fromSteps) as $id => $step) {
            $fields = $this->fields($fromSteps[$id], $step);

            if ($fields !== []) {
                $changed[] = [
                    'id' => (int) $id,
                    'label' => $step['label'] ?? null,
                    'fields' => $fields,
                ];
            }
        }

        $fromConnections = $this->indexConnections($from['connections'] ?? []);
        $toConnections = $this->indexConnections($to['connections'] ?? []);

        $connectionsAdded = [];
        foreach (array_diff_key($toConnections, $fromConnections) as $signature => $connection) {
            $connectionsAdded[] = ['from_step_id' => $connection['from'], 'to_step_id' => $connection['to']];
        }

        $connectionsRemoved = [];
        foreach (array_diff_key($fromConnections, $toConnections) as $signature => $connection) {
            $connectionsRemoved[] = ['from_step_id' => $connection['from'], 'to_step_id' => $connection['to']];
        }

        return [
            'steps' => [
                'added' => $added,
                'removed' => $removed,
                'changed' => $changed,
            ],
            'connections' => [
                'added' => $connectionsAdded,
                'removed' => $connectionsRemoved,
            ],
            'summary' => [
                'steps_added' => count($added),
                'steps_removed' => count($removed),
                'steps_changed' => count($changed),
                'connections_added' => count($connectionsAdded),
                'connections_removed' => count($connectionsRemoved),
            ],
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $steps
     * @return array<int, array<string, mixed>>
     */
    private function indexById(array $steps): array
    {
        $indexed = [];

        foreach ($steps as $step) {
            if (isset($step['id'])) {
                $indexed[(int) $step['id']] = $step;
            }
        }

        ksort($indexed);

        return $indexed;
    }

    /**
     * @param  list<array<string, mixed>>  $connections
     * @return array<string, array{from: int, to: int}>
     */
    private function indexConnections(array $connections): array
    {
        $indexed = [];

        foreach ($connections as $connection) {
            $from = (int) ($connection['from_step_id'] ?? 0);
            $to = (int) ($connection['to_step_id'] ?? 0);

            $indexed[$from.'->'.$to] = ['from' => $from, 'to' => $to];
        }

        return $indexed;
    }

    /**
     * @param  array<string, mixed>  $step
     * @return array<string, mixed>
     */
    private function stepHead(array $step, int $id): array
    {
        return [
            'id' => $id,
            'label' => $step['label'] ?? null,
            'step_type' => $step['step_type'] ?? null,
        ];
    }

    /**
     * Field-level differences of a step that exists on both sides.
     *
     * @param  array<string, mixed>  $from
     * @param  array<string, mixed>  $to
     * @return array<string, array{from: mixed, to: mixed}>
     */
    private function fields(array $from, array $to): array
    {
        $fields = [];

        foreach (['label', 'step_type'] as $key) {
            if (($from[$key] ?? null) !== ($to[$key] ?? null)) {
                $fields[$key] = ['from' => $from[$key] ?? null, 'to' => $to[$key] ?? null];
            }
        }

        $fromConfig = is_array($from['config'] ?? null) ? $from['config'] : [];
        $toConfig = is_array($to['config'] ?? null) ? $to['config'] : [];

        $config = [];

        foreach (array_keys($fromConfig + $toConfig) as $key) {
            $before = $fromConfig[$key] ?? null;
            $after = $toConfig[$key] ?? null;

            if ($before !== $after) {
                $config[$key] = ['from' => $before, 'to' => $after];
            }
        }

        if ($config !== []) {
            $fields['config'] = $config;
        }

        return $fields;
    }
}
