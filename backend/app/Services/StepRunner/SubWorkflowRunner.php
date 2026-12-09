<?php

namespace App\Services\StepRunner;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\Workflow;
use App\Services\WorkflowSnapshot;
use Illuminate\Support\Facades\Log;

/**
 * Start another workflow from a step.
 *
 * The nested run gets its own Execution row and is dispatched on the queue, so
 * the parent step returns immediately. `_workflow_depth` carries the call depth
 * through the input to stop runaway recursion.
 */
class SubWorkflowRunner implements DescribesConfig, InheritsEffectScope, StepRunnerInterface, WorkspaceAware
{
    use InterpolatesInput;

    private const DEFAULT_MAX_DEPTH = 3;

    /**
     * The effect namespace of the step that called this run (set by the
     * dispatcher). The child inherits it, so a replay of the parent finds the
     * claims its child already wrote (#155).
     */
    private ?string $effectScope = null;

    public function forEffectScope(?string $scope): static
    {
        $this->effectScope = $scope;

        return $this;
    }

    /**
     * The caller's workspace. A sub-workflow is resolved inside it and nowhere
     * else: without this, a step config could name a workflow in another
     * tenant and the engine would dispatch it, with that tenant's integrations.
     */
    private ?int $workspaceId = null;

    public function forWorkspace(?int $workspaceId): static
    {
        $this->workspaceId = $workspaceId;

        return $this;
    }

    public function run(array $input, array $config): array
    {
        $workflowId = $config['workflow_id'] ?? null;
        $workflowName = trim((string) ($config['workflow'] ?? ''));

        // Fail closed: no workspace context means nothing is visible.
        if ($this->workspaceId === null) {
            return $this->notFound();
        }

        $workflow = null;

        if ($workflowId !== null && $workflowId !== '') {
            $workflow = Workflow::query()
                ->where('workspace_id', $this->workspaceId)
                ->find((int) $workflowId);
        } elseif ($workflowName !== '') {
            $candidates = Workflow::query()
                ->where('workspace_id', $this->workspaceId)
                ->where('name', $workflowName)
                ->limit(2)
                ->get();

            if ($candidates->count() > 1) {
                return [
                    'success' => false,
                    'error' => "Sub-workflow name '{$workflowName}' is ambiguous in this workspace; use workflow_id.",
                ];
            }

            $workflow = $candidates->first();
        }

        if (! $workflow) {
            return $this->notFound();
        }

        if ($workflow->steps()->count() === 0) {
            return [
                'success' => false,
                'error' => "Sub-workflow '{$workflow->name}' has no steps.",
            ];
        }

        $depth = (int) ($input['_workflow_depth'] ?? 0);
        $maxDepth = isset($config['max_depth']) && is_numeric($config['max_depth'])
            ? max(1, (int) $config['max_depth'])
            : self::DEFAULT_MAX_DEPTH;

        if ($depth >= $maxDepth) {
            return [
                'success' => false,
                'error' => "Sub-workflow recursion limit reached ({$maxDepth}).",
            ];
        }

        $includeInput = filter_var(
            $config['include_input'] ?? true,
            FILTER_VALIDATE_BOOLEAN,
            FILTER_NULL_ON_FAILURE
        ) ?? true;

        $payload = $includeInput ? $input : [];

        if (! empty($config['input']) && is_array($config['input'])) {
            $payload = array_merge($payload, $this->mapInput($config['input'], $input));
        }

        $payload['_workflow_depth'] = $depth + 1;

        $version = app(WorkflowSnapshot::class)->pin($workflow);

        $execution = Execution::create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version?->id,
            'triggered_by' => 'sub_workflow',
            'status' => 'pending',
            'input_data' => $payload,
            // One namespace for the whole call tree: the child's sends are the
            // parent step's effects, and a replay of the parent skips them (#155).
            'effect_scope' => $this->effectScope,
        ]);

        try {
            DispatcherJob::dispatch($execution);
        } catch (\Throwable $e) {
            Log::error('SubWorkflowRunner: dispatch failed', [
                'workflow_id' => $workflow->id,
                'error' => $e->getMessage(),
            ]);

            return [
                'success' => false,
                'error' => 'Could not dispatch the sub-workflow: '.$e->getMessage(),
            ];
        }

        return [
            'success' => true,
            'data' => [
                'workflow_id' => $workflow->id,
                'workflow_name' => $workflow->name,
                'execution_id' => $execution->id,
                'depth' => $payload['_workflow_depth'],
            ],
            'message' => "Sub-workflow '{$workflow->name}' dispatched (execution #{$execution->id}).",
        ];
    }

    /**
     * One answer for every "not here" case — an id from another workspace, an
     * unknown name, or no tenant context. Identical text on purpose: a distinct
     * message would confirm that the id exists somewhere.
     *
     * @return array{success: false, error: string}
     */
    private function notFound(): array
    {
        return [
            'success' => false,
            'error' => 'Sub-workflow not found. Provide workflow_id or an exact workflow name.',
        ];
    }

    /**
     * Resolve {{placeholders}} inside a key => value map.
     *
     * @param  array<string, mixed>  $map
     * @return array<string, mixed>
     */
    private function mapInput(array $map, array $input): array
    {
        $resolved = [];

        foreach ($map as $key => $value) {
            $resolved[$key] = is_string($value) ? $this->interpolate($value, $input) : $value;
        }

        return $resolved;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'workflow_id', 'label' => 'Workflow ID', 'type' => 'number', 'placeholder' => '12', 'help' => 'Ou son nom ci-dessous. Le sous-workflow démarre et rend la main tout de suite : il n\'attend pas.'],
            ['key' => 'workflow', 'label' => '…ou nom du workflow', 'type' => 'text', 'placeholder' => 'Envoyer la facture'],
            ['key' => 'max_depth', 'label' => 'Profondeur max', 'type' => 'number', 'placeholder' => '3', 'help' => 'Garde-fou contre les appels circulaires.'],
        ];
    }
}
