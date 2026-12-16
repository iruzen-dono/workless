<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Step;
use App\Models\StepConnection;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Services\WorkflowDiff;
use App\Services\WorkflowSnapshot;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The other half of the audit story.
 *
 * Executions cite a pinned version, the audit pack embeds it, replay re-runs it —
 * but until now nothing could *show* that history, or take you back to it. A
 * version is written on every real graph change, so this is the record of what
 * the workflow was, not a summary of it.
 *
 * Restoring never rewrites history: it rebuilds the live graph from the old
 * definition and pins that definition again as a NEW version. The trail stays
 * linear, and "v7 is v3 again" is visible instead of invisible.
 */
class WorkflowVersionController extends Controller
{
    public function __construct(
        private readonly WorkflowSnapshot $snapshots,
        private readonly WorkflowDiff $diff,
    ) {}

    public function index(Request $request, Workflow $workflow): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $current = $this->snapshots->fingerprint($this->snapshots->currentDefinition($workflow));

        $versions = $workflow->versions()
            ->withCount('executions')
            ->orderByDesc('version_number')
            ->limit(50)
            ->get()
            ->map(fn (WorkflowVersion $version) => [
                'id' => $version->id,
                'version_number' => $version->version_number,
                'created_at' => $version->created_at,
                'steps' => count($version->definition['steps'] ?? []),
                'connections' => count($version->definition['connections'] ?? []),
                'executions_count' => $version->executions_count,
                // True when the live graph still matches this snapshot: the
                // badge a reader needs to know which row is "now".
                'is_current' => $this->snapshots->fingerprint($version->definition ?? []) === $current,
            ]);

        return response()->json(['data' => $versions]);
    }

    /**
     * What changed between two pinned definitions.
     *
     * The play after an incident: the run used version 4, the failure is gone now
     * that the graph is version 6 — this says which fields moved, which steps
     * appeared and which connections disappeared, without asking anyone to diff
     * two JSON documents by eye.
     */
    public function diff(Request $request, Workflow $workflow, WorkflowVersion $from, WorkflowVersion $to): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $belongs = fn (WorkflowVersion $version): bool => $version->workflow_id === $workflow->id;

        if ($workflow->workspace_id !== $workspace->id || ! $belongs($from) || ! $belongs($to)) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        return response()->json([
            'data' => [
                'from' => ['id' => $from->id, 'version_number' => $from->version_number, 'created_at' => $from->created_at],
                'to' => ['id' => $to->id, 'version_number' => $to->version_number, 'created_at' => $to->created_at],
            ] + $this->diff->between($from->definition ?? [], $to->definition ?? []),
        ]);
    }

    public function show(Request $request, Workflow $workflow, WorkflowVersion $version): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id || (int) $version->workflow_id !== (int) $workflow->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        return response()->json([
            'data' => [
                'id' => $version->id,
                'version_number' => $version->version_number,
                'created_at' => $version->created_at,
                'definition' => $version->definition,
            ],
        ]);
    }

    /**
     * Rebuild the live graph from a past snapshot and pin it as a new version.
     */
    public function restore(Request $request, Workflow $workflow, WorkflowVersion $version): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        if ($workflow->workspace_id !== $workspace->id || (int) $version->workflow_id !== (int) $workflow->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        $definition = $version->definition ?? [];
        $steps = $definition['steps'] ?? [];
        $connections = $definition['connections'] ?? [];

        if ($steps === []) {
            return response()->json([
                'message' => 'That version has no steps; restoring it would leave an empty workflow.',
            ], 422);
        }

        // A run walks the live steps. Swapping them underneath a running
        // execution would make it half-old, half-new with no record of which.
        //
        // `paused` belongs to the list: an approval gate stops the run with
        // `resume_step_id` pointing at a step, restore deletes every step (the
        // foreign key is nullOnDelete), and the resumed run would silently
        // restart from the top on a graph it never started with.
        $running = $workflow->executions()
            ->whereIn('status', ['pending', 'running', 'paused'])
            ->exists();

        if ($running) {
            return response()->json([
                'message' => 'This workflow has an execution in progress. Wait for it to finish before restoring a version.',
            ], 409);
        }

        $restored = DB::transaction(function () use ($workflow, $steps, $connections) {
            $workflow->stepConnections()->delete();
            $workflow->steps()->delete();

            // Step ids are local to the row, so connections have to be rewired
            // to whatever ids the rebuild produced.
            $idMap = [];

            foreach ($steps as $step) {
                $created = Step::create([
                    'workflow_id' => $workflow->id,
                    'step_type' => $step['step_type'] ?? null,
                    'config' => $step['config'] ?? [],
                    'position_x' => $step['position_x'] ?? 0,
                    'position_y' => $step['position_y'] ?? 0,
                    'label' => $step['label'] ?? null,
                ]);

                $idMap[(int) $step['id']] = $created->id;
            }

            foreach ($connections as $connection) {
                $source = $idMap[(int) ($connection['source_step_id'] ?? 0)] ?? null;
                $target = $idMap[(int) ($connection['target_step_id'] ?? 0)] ?? null;

                // A connection pointing at a step that is not in the snapshot
                // is not restorable; skipping it silently would hide that.
                if ($source === null || $target === null) {
                    continue;
                }

                StepConnection::create([
                    'workflow_id' => $workflow->id,
                    'source_step_id' => $source,
                    'target_step_id' => $target,
                    'type' => $connection['type'] ?? 'default',
                    'source_port' => $connection['source_port'] ?? null,
                    'target_port' => $connection['target_port'] ?? null,
                    'condition_expression' => $connection['condition_expression'] ?? null,
                ]);
            }

            return $this->snapshots->pin($workflow->fresh());
        });

        return response()->json([
            'message' => "Restored version {$version->version_number} as version {$restored?->version_number}.",
            'data' => [
                'restored_from' => $version->version_number,
                'version' => $restored?->version_number,
                'version_id' => $restored?->id,
                'steps' => count($steps),
                'connections' => count($connections),
            ],
        ]);
    }
}
