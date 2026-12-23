<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Jobs\DispatcherJob;
use App\Models\ApprovalRequest;
use App\Models\Execution;
use App\Services\Approvals\ApprovalExpiry;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ApprovalController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $requests = ApprovalRequest::whereHas('execution.workflow', function ($q) use ($workspace) {
            $q->where('workspace_id', $workspace->id);
        })->with(['execution.workflow', 'step', 'approver'])
            ->orderBy('created_at', 'desc')
            ->paginate($this->perPage($request));

        return response()->json($requests);
    }

    public function pending(Request $request): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        $requests = ApprovalRequest::where('status', 'pending')
            ->whereHas('execution.workflow', function ($q) use ($workspace) {
                $q->where('workspace_id', $workspace->id);
            })
            ->with(['execution', 'step', 'execution.workflow'])
            ->orderBy('created_at', 'desc')
            ->get();

        return response()->json(['data' => $requests]);
    }

    public function respond(Request $request, ApprovalRequest $approvalRequest): JsonResponse
    {
        $workspace = $request->attributes->get('workspace');

        // Verify workspace access
        if ($approvalRequest->execution->workflow->workspace_id !== $workspace->id) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        if ($approvalRequest->status !== 'pending') {
            // A cancelled request was never answered: saying "already been
            // responded to" pointed the reader at an answer nobody gave.
            $message = match ($approvalRequest->status) {
                'cancelled' => 'This request was cancelled: the run stopped before anyone answered.',
                'expired' => 'This request has expired: the run was stopped.',
                default => 'This request has already been responded to.',
            };

            return response()->json(['message' => $message], 422);
        }

        // A pending request is not enough: the run itself has to be waiting on
        // it. A cancelled (or otherwise finished) run leaves its request behind
        // — answering it would wake a run the user stopped on purpose.
        $execution = $approvalRequest->execution;

        if (! $execution instanceof Execution || $execution->status !== 'paused') {
            return response()->json(['message' => 'This run is no longer waiting for an approval.'], 422);
        }

        // The deadline passed while nobody answered: the run is already dead on
        // paper, and approving it now would wake nothing. Expire it for real —
        // same outcome as the reaper — and say so.
        if ($approvalRequest->expires_at !== null && Carbon::parse($approvalRequest->expires_at)->isPast()) {
            app(ApprovalExpiry::class)->expire($approvalRequest);

            return response()->json(['message' => 'This approval request has expired: the run was stopped.'], 422);
        }

        $validated = $request->validate([
            'decision' => 'required|in:approved,rejected',
            'note' => 'nullable|string|max:1000',
        ]);

        $decision = $validated['decision'];

        $approvalRequest->update([
            'status' => $decision,
            'approved_by' => $request->user()?->id,
            'response_note' => $validated['note'] ?? null,
            'responded_at' => now(),
        ]);

        // Resume execution if approved
        if ($decision === 'approved') {
            $execution->update([
                'status' => 'running',
                'resumed_at' => now(),
            ]);

            // Re-dispatch the execution
            DispatcherJob::dispatch($execution);

            return response()->json([
                'message' => 'Approved! Execution resumed.',
                'data' => $approvalRequest->fresh()->load(['execution.workflow', 'step', 'approver']),
            ]);
        }

        // If rejected, mark execution as failed. The cursor is cleared and the
        // duration is closed out here exactly as the expiry and the reaper do —
        // a rejected run is over, not a paused run without a gate.
        $execution->update([
            'status' => 'failed',
            'completed_at' => now(),
            'resume_step_id' => null,
            'duration_ms' => $execution->started_at
                ? (int) now()->diffInMilliseconds($execution->started_at, true)
                : null,
            'error_message' => 'Step rejected: '.($validated['note'] ?? 'No reason provided'),
        ]);

        return response()->json([
            'message' => 'Rejected. Execution terminated.',
            'data' => $approvalRequest->fresh()->load(['execution.workflow', 'step', 'approver']),
        ]);
    }
}
