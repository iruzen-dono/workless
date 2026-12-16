<?php

namespace App\Jobs;

use App\Models\ApprovalRequest;
use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\ExecutionStepResult;
use App\Models\Step;
use App\Models\StepConnection;
use App\Models\Workflow;
use App\Services\Effects\EffectLedger;
use App\Services\Notifications\FailureNotifier;
use App\Services\Notifications\FailureThreshold;
use App\Services\StepRunner\StepRunnerService;
use App\Support\StepBudget;
use Carbon\Carbon;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class DispatcherJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /** Step types that only describe how a run started; they are never executed. */
    public const TRIGGER_TYPES = ['webhook', 'schedule'];

    /** Absolute ceiling on loop passes, whatever the step config says. */
    public const LOOP_HARD_CAP = 50;

    /** @var array<int, int> passes already run, per loop step id */
    private array $loopIterations = [];

    public int $executionId;

    public string $priority = 'default';

    /**
     * The number of times the job may be attempted before the queue gives up.
     *
     * `release()` consumes a JOB attempt, not a step attempt, and the worker
     * runs `--tries=3` (docker-compose.yml) — a fixed ceiling either kills a
     * workflow with several retrying steps or caps the whole run at a handful
     * of releases. The budget is derived from the graph instead: every step's
     * worst case, plus a margin for the concurrency requeues, which are waits
     * and not retries. The queue reads `maxTries` from the payload, so it is
     * set here rather than as a constant.
     */
    public int $tries = 1;

    /**
     * How long the worker lets this job run before it SIGALRMs it.
     *
     * A `delay` step sleeps in this process and an `agent` step may legitimately
     * spend `workless.agent.timeout` seconds (120 by default): the framework's
     * 60 s default killed both mid-run. The queue's `retry_after` has to stay
     * above this value, or the job is handed out again while it still runs.
     */
    public int $timeout = 600;

    /** How long a run waits between two attempts at a free concurrency slot. */
    public const CONCURRENCY_WAIT_SECONDS = 15;

    /**
     * How many times a run may wait for a slot before it is failed instead.
     *
     * 240 × 15s = one hour. A limit is meant to serialise runs, not to drop
     * them, so the budget is generous — but a workflow stuck at its cap (an
     * execution left `running` by a crash) must not requeue for ever, and the
     * person who owns it deserves a message that says what happened.
     */
    public const MAX_CONCURRENCY_WAITS = 240;

    private ?Execution $execution = null;

    public function __construct(Execution $execution, public int $concurrencyWaits = 0)
    {
        $this->executionId = $execution->id;

        $releases = 0;
        foreach ($execution->workflow?->steps()->get() ?? [] as $step) {
            $releases += max(0, $this->retryPolicy($step)[1] - 1);
        }

        // 1 initial attempt + every retry release. Waiting for a concurrency
        // slot is not a retry: it re-dispatches a *new* job with a fresh budget
        // instead of burning this one's (see the `release()` that used to live
        // there, which killed any run that waited more than ~150 s).
        $this->tries = 1 + $releases;
    }

    public function handle(StepRunnerService $stepRunnerService): void
    {
        $this->execution = Execution::find($this->executionId);

        if (! $this->execution) {
            Log::error("DispatcherJob: Execution {$this->executionId} not found.");

            return;
        }

        // Cancelled before the worker picked it up: never mark it running.
        if ($this->execution->status === 'cancelled') {
            $this->log('info', "Execution {$this->executionId} was cancelled before the dispatcher started; not running.");

            return;
        }

        $limit = $this->execution->workflow?->max_concurrent;

        if ($limit !== null && $limit > 0) {
            $running = Execution::where('workflow_id', $this->execution->workflow_id)
                ->where('status', 'running')
                ->whereKeyNot($this->execution->id)
                ->count();

            if ($running >= $limit) {
                $waits = $this->concurrencyWaits + 1;

                if ($waits > self::MAX_CONCURRENCY_WAITS) {
                    $minutes = (int) round(self::MAX_CONCURRENCY_WAITS * self::CONCURRENCY_WAIT_SECONDS / 60);

                    $this->log('error', "Concurrency limit reached for {$minutes} min; giving up on execution #{$this->execution->id}.");
                    $this->completeExecution(
                        'failed',
                        "The workflow stayed at its concurrency limit (max_concurrent = {$limit}) for {$minutes} minutes; "
                        .'this run never got a slot. Check for an execution left running.'
                    );

                    return;
                }

                $this->log(
                    'info',
                    "Concurrency limit reached ({$running}/{$limit}) for this workflow; requeueing execution #{$this->execution->id} in "
                    .self::CONCURRENCY_WAIT_SECONDS.'s (wait '.$waits.'/'.self::MAX_CONCURRENCY_WAITS.').'
                );

                if ($this->job !== null) {
                    // A *new* job, not `release()`: releasing spends this job's
                    // `$tries`, so a run that waited long enough died with
                    // MaxAttemptsExceededException instead of starting (#125).
                    self::dispatch($this->execution, $waits)->delay(now()->addSeconds(self::CONCURRENCY_WAIT_SECONDS));

                    return;
                }

                $this->log('warn', 'No queue context available to requeue; running anyway.');
            }
        }

        $this->execution->update([
            'status' => 'running',
            // Set the start time on the first transition to running; a
            // requeued retry resumes with the original start time intact.
            ...($this->execution->status !== 'running' ? ['started_at' => now()] : []),
        ]);

        try {
            Log::debug('DispatcherJob: handle() entering try block', ['execution' => $this->executionId]);
            $workflow = $this->execution->workflow;
            if (! $workflow) {
                throw new \RuntimeException('Workflow not found for execution.');
            }

            $steps = $workflow->steps()->get()->keyBy('id');
            $connections = $workflow->stepConnections()->get();

            if ($steps->isEmpty()) {
                $this->log('warn', 'Workflow has no steps to execute.');
                $this->completeExecution('completed');

                return;
            }

            // Index connections by type for fast lookup
            $successConnections = $connections->where('type', 'success')->groupBy('source_step_id');
            $errorConnections = $connections->where('type', 'error')->groupBy('source_step_id');

            // Build the dependency degree over every edge, not only `success`:
            // a step reachable solely through a condition's false branch or an
            // error handler is not a starting step. Counting `success` alone
            // made it one, which is how both branches of a condition ran.
            $inDegree = [];
            foreach ($steps as $stepId => $step) {
                $inDegree[$stepId] = 0;
            }
            foreach ($connections as $conn) {
                if ($steps->has($conn->target_step_id)) {
                    $inDegree[$conn->target_step_id] = ($inDegree[$conn->target_step_id] ?? 0) + 1;
                }
            }

            // Starting steps: nothing points at them
            $startingStepIds = [];
            foreach ($inDegree as $stepId => $degree) {
                if ($degree === 0) {
                    $startingStepIds[] = $stepId;
                }
            }

            if (empty($startingStepIds)) {
                $startingStepIds = [$steps->keys()->first()];
                $this->log('warn', 'No starting steps found, using first step.');
            }

            // Trigger-type steps (webhook, schedule) never execute: they only
            // represent how the run started. error_handler steps only run on failure.
            $skippedTypes = [...self::TRIGGER_TYPES, 'error_handler'];

            $startingStepIds = array_values(array_filter($startingStepIds, function ($id) use ($steps, $skippedTypes) {
                $step = $steps->get($id);

                return $step && ! in_array($step->step_type, $skippedTypes, true);
            }));
            if (empty($startingStepIds)) {
                // All start steps were triggers — follow their success connections
                $triggerIds = $steps->filter(fn ($step) => in_array($step->step_type, self::TRIGGER_TYPES, true))->keys();
                $startingStepIds = $connections->where('type', 'success')
                    ->whereIn('source_step_id', $triggerIds)
                    ->pluck('target_step_id')
                    ->toArray();
            }

            // Retry support: start at the failed step and treat everything else
            // as already executed so dependency checks don't block it.
            $resumeStepId = $this->execution->resume_step_id;

            if ($resumeStepId !== null && $steps->has((int) $resumeStepId)) {
                $startingStepIds = [(int) $resumeStepId];
                $this->log('info', "Resuming execution at step #{$resumeStepId}.");
            }

            // Main execution loop
            $executed = [];
            $stepResults = [];

            // A job killed by the worker (or by a restart) comes back with one
            // try fewer. The steps that already completed must not run a second
            // time: their outbound effects are not idempotent.
            foreach ($this->execution->executionStepResults()->where('status', 'completed')->pluck('step_id') as $completedStepId) {
                $executed[(int) $completedStepId] = true;
            }
            if ($resumeStepId !== null && $steps->has((int) $resumeStepId)) {
                // Mark only the steps upstream of the resume point as already
                // run, so the resume step's dependency checks pass but its
                // downstream still executes.
                foreach ($this->ancestorsOf((int) $resumeStepId, $successConnections, $steps) as $ancestorId) {
                    $executed[$ancestorId] = true;
                }
            }
            $queue = $startingStepIds;
            /** @var array<int, int> allowed re-executions left, per step id (loop decisions) */
            $reRuns = [];
            $inputData = $this->execution->input_data ?? [];

            if ($resumeStepId !== null && $steps->has((int) $resumeStepId)) {
                // A delayed retry replays one step, not the run. That step must
                // receive what it received the first time: the trigger payload
                // alone made `{{id}}` — filled by an upstream step — resolve to
                // an empty string on the second attempt.
                $recorded = $this->execution->executionStepResults()
                    ->where('step_id', (int) $resumeStepId)
                    ->first()?->input_data;

                if (is_array($recorded) && $recorded !== []) {
                    $inputData = $recorded;
                } else {
                    // No row to read: rebuild from the steps that completed,
                    // in the order they did, as the API's retry does.
                    foreach ($this->execution->executionStepResults()->where('status', 'completed')->orderBy('id')->get() as $done) {
                        $inputData[$done->step_id] = $done->output_data;

                        if (is_array($done->output_data['data'] ?? null)) {
                            $inputData = array_merge($inputData, $done->output_data['data']);
                        }
                    }
                }
            }

            $hasErrors = false;

            while (! empty($queue)) {
                // A cancel mid-run wins over the queue: stop before the next
                // step and never reach completeExecution().
                $this->execution->refresh();
                if ($this->execution->status === 'cancelled') {
                    $nextStep = $steps->get($queue[0]);
                    $this->log('info', 'Execution cancelled; stopping before step '.($nextStep->label ?? $queue[0]).'.');

                    return;
                }

                $currentStepId = array_shift($queue);
                $currentStep = $steps->get($currentStepId);

                if (! $currentStep) {
                    continue;
                }

                if (isset($executed[$currentStepId])) {
                    if (empty($reRuns[$currentStepId])) {
                        // A step that already completed is not run again, but
                        // the run must continue past it — otherwise a resumed
                        // job stops at the first step it had finished.
                        foreach ($successConnections[$currentStepId] ?? [] as $conn) {
                            $targetId = (int) $conn->target_step_id;

                            if ($steps->has($targetId) && ! in_array($targetId, $queue, true)) {
                                $queue[] = $targetId;
                            }
                        }

                        continue;
                    }

                    $reRuns[$currentStepId]--;
                    if ($reRuns[$currentStepId] <= 0) {
                        unset($reRuns[$currentStepId]);
                    }
                }

                // Check dependencies (only success connections, skip trigger/ignored steps)
                $deps = $connections->where('target_step_id', $currentStepId)->where('type', 'success')
                    ->reject(function ($conn) use ($steps) {
                        $source = $steps->get($conn->source_step_id);

                        return $source && in_array($source->step_type, [...self::TRIGGER_TYPES, 'error_handler'], true);
                    });
                $allDepsExecuted = true;
                foreach ($deps as $dep) {
                    if (! isset($executed[$dep->source_step_id])) {
                        $allDepsExecuted = false;
                        break;
                    }
                }
                if (! $allDepsExecuted) {
                    $queue[] = $currentStepId;

                    continue;
                }

                // Execute the step. A loop step receives the pass counter it
                // must decide on; everything else gets the plain payload.
                $stepInput = $inputData;
                if ($currentStep->step_type === 'loop') {
                    $stepInput['_loop_iteration'] = $this->loopIterations[$currentStepId] ?? 1;
                }

                $result = $this->executeStep($currentStep, $stepRunnerService, $stepInput);
                $executed[$currentStepId] = true;
                $stepResults[$currentStepId] = $result;

                // Loop: when the runner says "not done", re-arm the body and run
                // it again. The loop step is queued behind its own body, so the
                // body finishes before the next decision.
                if ($currentStep->step_type === 'loop') {
                    $iteration = $this->loopIterations[$currentStepId] ?? 1;
                    $complete = (bool) ($result['loop_complete'] ?? true);

                    $body = $this->downstreamOf($currentStepId, $successConnections, $steps);

                    if (! $complete && $iteration >= self::LOOP_HARD_CAP) {
                        $this->log('warn', "Loop '{$currentStep->label}' hit the hard cap of ".self::LOOP_HARD_CAP.' passes; stopping it.');
                        $complete = true;
                    }

                    if (! $complete && $body === []) {
                        $this->log('warn', "Loop '{$currentStep->label}' has nothing to repeat; completing it.");
                        $complete = true;
                    }

                    if (! $complete) {
                        $this->loopIterations[$currentStepId] = $iteration + 1;

                        // The body must run again, so it is no longer "done"...
                        foreach ($body as $bodyStepId) {
                            unset($executed[$bodyStepId], $stepResults[$bodyStepId]);
                        }

                        // ...but the loop itself stays satisfied, otherwise the
                        // body would wait on its own predecessor forever.
                        $executed[$currentStepId] = true;
                        $reRuns[$currentStepId] = ($reRuns[$currentStepId] ?? 0) + 1;

                        // Body first, decision after: the loop must not decide
                        // again before its body has actually run a pass.
                        foreach ($successConnections[$currentStepId] ?? [] as $conn) {
                            $targetId = (int) $conn->target_step_id;

                            // One body pass is already pending: queueing it twice
                            // would burn the next pass without running it.
                            if ($steps->has($targetId) && ! in_array($targetId, $queue, true)) {
                                $queue[] = $targetId;
                            }
                        }

                        $queue[] = $currentStepId;

                        $this->log('info', "Loop '{$currentStep->label}': pass {$iteration} done, re-running its body.");

                        continue;
                    }
                }

                // Handle pending approval — pause execution
                if (! empty($result['approval_required'])) {
                    $this->log('info', "Step '{$currentStep->label}' requires approval — pausing execution.");

                    ApprovalRequest::create([
                        'execution_id' => $this->execution->id,
                        'step_id' => $currentStep->id,
                        'status' => 'pending',
                        'message' => $result['approval_message'] ?? 'Approval required',
                        'input_snapshot' => $inputData,
                        // Nobody answers forever? The deadline makes the run
                        // fail instead of parking it (`workless:reap`).
                        'expires_at' => now()->addHours((int) config('workless.approval_ttl_hours', 72)),
                    ]);

                    $this->completeExecution('paused');

                    return;
                }

                // Handle step failure
                if (! $result['success'] && $currentStep->step_type !== 'condition') {
                    // Check for error handlers
                    $handlers = $errorConnections[$currentStepId] ?? collect();
                    if ($handlers->isNotEmpty()) {
                        $hasErrors = true;
                        $errorPayload = [
                            '_error' => [
                                'message' => $result['error'] ?? 'Step failed',
                                'step_label' => $currentStep->label,
                                'step_type' => $currentStep->step_type,
                                'step_id' => $currentStep->id,
                                'attempts' => $result['attempts'] ?? null,
                            ],
                        ];

                        // Run each error handler
                        foreach ($handlers as $errorConn) {
                            $handlerStep = $steps->get($errorConn->target_step_id);
                            if ($handlerStep && ! isset($executed[$handlerStep->id])) {
                                $this->log('info', "Routing error from '{$currentStep->label}' to error handler '{$handlerStep->label}'");
                                $handlerResult = $this->executeStep($handlerStep, $stepRunnerService, array_merge($inputData, $errorPayload));
                                $executed[$handlerStep->id] = true;
                                $stepResults[$handlerStep->id] = $handlerResult;
                                // Pass handler output as input
                                if (isset($handlerResult['data'])) {
                                    $inputData = array_merge($inputData, $handlerResult['data']);
                                } else {
                                    $inputData[$handlerStep->id] = $handlerResult;
                                }
                            }
                        }

                        // After error handled, continue downstream of error handler if connected
                        foreach ($handlers as $errorConn) {
                            $handlerNext = $successConnections[$errorConn->target_step_id] ?? collect();
                            foreach ($handlerNext as $nextConn) {
                                $nextId = $nextConn->target_step_id;
                                if (! isset($executed[$nextId]) && $steps->has($nextId)) {
                                    $queue[] = $nextId;
                                }
                            }
                        }

                        continue; // Don't process normal next steps for failed step
                    }

                    // No error handler: either stop the execution (default) or keep going.
                    $onError = $this->onErrorMode($currentStep);

                    if ($onError === 'stop') {
                        throw new \RuntimeException(
                            "Step '{$currentStep->label}' (type: {$currentStep->step_type}) failed: ".($result['error'] ?? 'Unknown error')
                        );
                    }

                    $hasErrors = true;
                    $inputData = array_merge($inputData, [
                        '_error' => [
                            'message' => $result['error'] ?? 'Step failed',
                            'step_label' => $currentStep->label,
                            'step_type' => $currentStep->step_type,
                            'step_id' => $currentStep->id,
                            'attempts' => $result['attempts'] ?? null,
                        ],
                    ]);

                    $this->log(
                        'warn',
                        "Step '{$currentStep->label}' failed; on_error={$onError}, continuing the execution.",
                        ['step_id' => $currentStep->id]
                    );
                    // Falls through to the normal output merge and success edges.
                }

                // Keep the whole step result addressable by step id (backward
                // compatible) and merge its `data` at the root for short paths.
                $inputData[$currentStep->id] = $result;

                if (isset($result['data'])) {
                    $stepData = is_array($result['data']) ? $result['data'] : ['value' => $result['data']];
                    $inputData = array_merge($inputData, $stepData);
                }

                // A condition's false branch is stored as an `error`
                // connection: its runner reports a boolean, not a failure, so
                // nothing else reads those edges -- and before this, both
                // handles were saved as `success`, which ran the two branches
                // of every condition whatever the test said.
                $falseCondition = $currentStep->step_type === 'condition'
                    && ($result['result'] ?? true) === false;

                if ($falseCondition) {
                    $this->log('info', "Condition '{$currentStep->label}' is false; following its false branch.");
                }

                // Queue next steps via the connection that matches the result.
                $nextConns = $falseCondition
                    ? ($errorConnections[$currentStepId] ?? collect())
                    : ($successConnections[$currentStepId] ?? collect());
                foreach ($nextConns as $conn) {
                    $targetId = $conn->target_step_id;
                    if (! isset($executed[$targetId]) && $steps->has($targetId)) {
                        if (! empty($conn->condition_expression)) {
                            $conditionMet = $this->evaluateCondition(
                                $conn->condition_expression,
                                $stepResults[$currentStepId] ?? []
                            );
                            if (! $conditionMet) {
                                $this->log('info', "Skipping step {$targetId} due to condition.");

                                continue;
                            }
                        }
                        $queue[] = $targetId;
                    }
                }
            }

            $this->completeExecution($hasErrors ? 'completed_with_errors' : 'completed');
        } catch (RetryLater $e) {
            // A delayed retry yielded. A real queue can requeue the job and
            // leave the execution running; the sync queue and dispatchSync()
            // drop the release silently, which used to leave the run `running`
            // for ever. There is no worker to hand the backoff to, so sleep
            // and resume here, the way the dispatcher did before #30.
            if (! $this->job instanceof SyncJob) {
                $this->release((int) ceil($e->delayMs / 1000));

                return;
            }

            usleep($e->delayMs * 1000);
            $this->handle($stepRunnerService);
        } catch (DelayDetached $e) {
            // The run reached a delay it refuses to sleep through. Park it and
            // hand the wait to the queue: a *new* job, like the concurrency
            // cap, because `release()` spends this job's tries and a one-hour
            // wait would kill the run with MaxAttemptsExceededException.
            if ($this->job !== null && ! $this->job instanceof SyncJob) {
                self::dispatch($this->execution, $this->concurrencyWaits)
                    ->delay(now()->addSeconds($e->seconds));

                return;
            }

            // No worker to hand the wait to (sync queue, or handle() called
            // directly): sleep here, as the dispatcher did before, then resume
            // in this process.
            $this->log('info', "Sync queue: sleeping {$e->seconds}s for a detached delay step.");
            usleep($e->seconds * 1_000_000);
            $this->handle($stepRunnerService);
        } catch (\Exception $e) {
            $this->log('error', 'Execution failed: '.$e->getMessage());
            $this->completeExecution('failed', $e->getMessage());
        }
    }

    /**
     * The queue gave up on the job — budget exhausted, worker killed, a fatal
     * error outside the try block. The run must not stay `running` for ever
     * with nobody left to move it.
     */
    public function failed(?\Throwable $exception = null): void
    {
        $execution = Execution::find($this->executionId);

        if (! $execution || in_array($execution->status, ['completed', 'completed_with_errors', 'failed', 'cancelled'], true)) {
            return;
        }

        $message = $exception?->getMessage() ?: 'The dispatcher job exhausted its retry budget.';

        $execution->update([
            'status' => 'failed',
            'completed_at' => now(),
            'resume_step_id' => null,
            'error_message' => $message,
        ]);

        ExecutionLog::create([
            'execution_id' => $execution->id,
            'step_id' => null,
            'level' => 'error',
            'message' => 'Execution failed: '.$message,
            'data' => [],
        ]);

        // The queue gave up: nobody else will move this run, so this is the
        // last chance to tell a human.
        app(FailureNotifier::class)->send($execution, $message);
    }

    private function executeStep(Step $step, StepRunnerService $runnerService, array $inputData): array
    {
        $this->log('info', "Starting step: {$step->label} ({$step->step_type})", ['step_id' => $step->id]);

        // Same step, same execution, several passes: a loop body runs again
        // with the same step id. The row keeps the latest pass and counts them.
        $stepResult = ExecutionStepResult::firstOrNew([
            'execution_id' => $this->execution->id,
            'step_id' => $step->id,
        ]);

        // A requeued retry re-enters the same step: same pass, next attempt.
        // `pass` counts DAG/loop passes; `attempt_number` counts tries.
        $resumingThisStep = $this->execution->resume_step_id === $step->id;
        $pass = $stepResult->exists && ! $resumingThisStep
            ? (int) ($stepResult->pass ?? 1) + 1
            : ((int) ($stepResult->pass ?? 0) ?: 1);

        if ($step->step_type === 'delay') {
            $finished = $this->parkOrResumeDelay($step, $stepResult, $inputData, $pass);

            if ($finished !== null) {
                return $finished;
            }
        }

        $stepResult->fill([
            'status' => 'running',
            'input_data' => $inputData,
            'started_at' => now(),
            'pass' => $pass,
        ])->save();

        // An effect that already left the machine is not sent twice. The key is
        // `root execution : step : pass`, so a replay — which runs a copy of the
        // graph, with new step ids — finds the claim its source wrote. Checked
        // before the retry loop on purpose: a claim only exists after a success,
        // so a retry after a provider refused still sends.
        $effectKey = null;
        $effectKind = null;
        $ledger = app(EffectLedger::class);

        if ($runnerService->hasOutboundEffect($step->step_type)) {
            $effectKey = $ledger->keyFor($this->execution, $step, $pass);
            $effectKind = $runnerService->effectKind($step->step_type);

            if ($already = $ledger->performedBy($effectKey)) {
                $stepResult->update([
                    'status' => 'skipped',
                    'output_data' => [
                        'success' => true,
                        'skipped' => true,
                        'reason' => $already,
                        'effect_key' => $effectKey,
                    ],
                    'completed_at' => now(),
                ]);

                $this->log('info', "Step {$step->label} skipped: {$already}", [
                    'step_id' => $step->id,
                    'effect_key' => $effectKey,
                ]);

                return [
                    'success' => true,
                    'skipped' => true,
                    'reason' => $already,
                ];
            }
        }

        [$retryEnabled, $maxTries, $waitMs, $exponential] = $this->retryPolicy($step);
        // Resume the attempt counter after a delayed retry was requeued.
        $attempt = (int) ($stepResult->attempt_number ?? 0);
        $output = ['success' => false, 'error' => 'Step did not run.'];

        while (true) {
            $attempt++;

            try {
                $output = $runnerService->run(
                    $step->step_type,
                    $inputData,
                    $step->config ?? [],
                    $this->execution->workflow?->workspace_id,
                    // A step that starts another run (sub_workflow) writes this
                    // namespace on the child, so the child's effects join the
                    // parent's ledger instead of starting their own (#155).
                    $ledger->keyFor($this->execution, $step, $pass),
                );
            } catch (\Throwable $e) {
                $output = ['success' => false, 'error' => $e->getMessage()];
            }

            $success = (bool) ($output['success'] ?? false);

            if ($success || ! $retryEnabled || $attempt >= $maxTries) {
                break;
            }

            $delay = $exponential
                ? min(30000, $waitMs * (2 ** ($attempt - 1)))
                : $waitMs;

            if ($delay > 0) {
                // Yield instead of sleeping: persist the counter and the resume
                // marker, release the job for the backoff window, and stop this
                // run. The next run resumes this step with the counter intact.
                $stepResult->update([
                    'status' => 'running',
                    'attempt_number' => $attempt,
                    'output_data' => $output,
                ]);

                $this->execution->update(['resume_step_id' => $step->id]);

                $this->log(
                    'warn',
                    "Step {$step->label} failed (attempt {$attempt}/{$maxTries}); requeueing in {$delay} ms.",
                    ['step_id' => $step->id, 'output' => $output]
                );

                throw new RetryLater($delay);
            }

            $this->log(
                'warn',
                "Step {$step->label} failed (attempt {$attempt}/{$maxTries}); retrying immediately.",
                ['step_id' => $step->id, 'output' => $output]
            );
        }

        $status = ($output['success'] ?? false) ? 'completed' : 'failed';
        $output['attempts'] = $attempt;

        if ($status === 'completed' && $effectKey !== null && $effectKind !== null) {
            $ledger->record($effectKey, $effectKind, $this->execution, $step, $pass);
        }

        $stepResult->update([
            'status' => $status,
            'output_data' => $output,
            'completed_at' => now(),
            'attempt_number' => $attempt,
            'error_message' => $status === 'failed' ? ($output['error'] ?? null) : null,
        ]);

        $this->log(
            $status === 'completed' ? 'info' : 'warn',
            "Step {$step->label} {$status} after {$attempt} attempt(s).",
            ['step_id' => $step->id, 'output' => $output]
        );

        return $output;
    }

    /**
     * A `delay` step either sleeps a few seconds in the worker or parks the run.
     *
     * Short delays stay inline: a queue round trip costs about as much as the
     * sleep. Above `workless.delay_inline_seconds` the step is written as
     * `pending` with the wake time in `output_data._detached_delay`, the resume
     * cursor points at it, and `DelayDetached` hands the wait to the queue — so
     * a one-hour delay costs a delayed job, not an hour of a worker. The marker
     * lives in the database, which is what makes the wait survive a worker
     * restart in between.
     *
     * @return array<string, mixed>|null the output when the wait is over, null to run inline
     */
    private function parkOrResumeDelay(Step $step, ExecutionStepResult $stepResult, array $inputData, int $pass): ?array
    {
        $seconds = (int) ($step->config['delay_seconds'] ?? 0);
        $inline = StepBudget::inlineLimit();

        if ($seconds <= $inline) {
            return null;
        }

        $marker = $stepResult->exists ? ($stepResult->output_data['_detached_delay'] ?? null) : null;

        if (is_array($marker) && isset($marker['resume_at'])) {
            $resumeAt = Carbon::parse((string) $marker['resume_at']);

            if (now()->lt($resumeAt)) {
                // Woken before the wake time (a restarted worker re-delivered the
                // job): hand the remainder back instead of spinning on it.
                $remaining = (int) max(1, now()->diffInSeconds($resumeAt, false));

                $this->execution->update(['resume_step_id' => $step->id]);
                $this->log('info', "Delay step {$step->label}: {$remaining}s left, requeueing.", ['step_id' => $step->id]);

                throw new DelayDetached($remaining, "{$remaining}s left.");
            }

            // The wait is over: complete the step with the delay it asked for and
            // continue in this same job — the queue already paid for the wait.
            $output = [
                'success' => true,
                'delayed_seconds' => $seconds,
                'waited_seconds' => $seconds,
                'detached' => true,
            ];

            $stepResult->update([
                'status' => 'completed',
                'input_data' => $inputData,
                'output_data' => $output,
                'completed_at' => now(),
                'pass' => $pass,
                'error_message' => null,
            ]);

            $this->log('info', "Delay step {$step->label}: {$seconds}s already elapsed while parked; continuing.", ['step_id' => $step->id]);

            return $output;
        }

        // First time here: park the run. `pending` is the honest status — the
        // step has not run yet, and the wake time is in the row, not in a
        // process that could be killed.
        $resumeAt = now()->addSeconds($seconds);

        $stepResult->fill([
            'status' => 'pending',
            'input_data' => $inputData,
            'output_data' => ['_detached_delay' => [
                'seconds' => $seconds,
                'resume_at' => $resumeAt->toIso8601String(),
            ]],
            'started_at' => now(),
            'completed_at' => null,
            'pass' => $pass,
            'error_message' => null,
        ])->save();

        $this->execution->update(['resume_step_id' => $step->id]);

        $this->log('info', "Delay step {$step->label}: parked for {$seconds}s, resuming at {$resumeAt->toIso8601String()}.", ['step_id' => $step->id]);

        throw new DelayDetached($seconds);
    }

    /**
     * Every step reachable from $stepId through success edges — the body a loop
     * has to re-arm when it takes another pass.
     *
     * @param  Collection<int, Collection<int, StepConnection>>  $successConnections
     * @param  Collection<int, Step>  $steps
     * @return list<int>
     */
    private function downstreamOf(int $stepId, $successConnections, $steps): array
    {
        $seen = [];
        $stack = [$stepId];

        while ($stack !== []) {
            $node = array_pop($stack);

            foreach ($successConnections[$node] ?? [] as $connection) {
                $target = (int) $connection->target_step_id;

                if (isset($seen[$target]) || ! $steps->has($target)) {
                    continue;
                }

                $seen[$target] = true;
                $stack[] = $target;
            }
        }

        return array_keys($seen);
    }

    /**
     * Every step that can reach $stepId through success edges — the steps that
     * must already have run before $stepId can start. Mirror of downstreamOf().
     *
     * @param  Collection<int, Collection<int, StepConnection>>  $successConnections
     * @param  Collection<int, Step>  $steps
     * @return list<int>
     */
    private function ancestorsOf(int $stepId, $successConnections, $steps): array
    {
        $parents = [];
        foreach ($successConnections as $sourceId => $connections) {
            foreach ($connections as $connection) {
                $parents[(int) $connection->target_step_id][] = (int) $sourceId;
            }
        }

        $seen = [];
        $stack = [$stepId];

        while ($stack !== []) {
            $node = array_pop($stack);

            foreach ($parents[$node] ?? [] as $parent) {
                if (isset($seen[$parent]) || ! $steps->has($parent)) {
                    continue;
                }

                $seen[$parent] = true;
                $stack[] = $parent;
            }
        }

        return array_keys($seen);
    }

    /**
     * Per-step retry policy, clamped to sane bounds (n8n's shape: 2-5 tries,
     * 0-5000 ms between attempts, fixed or exponential).
     *
     * @return array{0: bool, 1: int, 2: int, 3: bool}
     */
    private function retryPolicy(Step $step): array
    {
        $config = $step->config ?? [];

        $enabled = filter_var(
            $config['retry_on_fail'] ?? $config['retryOnFail'] ?? false,
            FILTER_VALIDATE_BOOLEAN,
            FILTER_NULL_ON_FAILURE
        ) ?? false;

        $maxTries = isset($config['max_tries']) || isset($config['maxTries'])
            ? (int) ($config['max_tries'] ?? $config['maxTries'])
            : 3;
        $maxTries = max(1, min(5, $maxTries));

        $waitMs = isset($config['wait_between_tries']) || isset($config['waitBetweenTries'])
            ? (int) ($config['wait_between_tries'] ?? $config['waitBetweenTries'])
            : 1000;
        $waitMs = max(0, min(5000, $waitMs));

        $exponential = ($config['backoff'] ?? 'fixed') === 'exponential';

        return [$enabled, $maxTries, $waitMs, $exponential];
    }

    private function evaluateCondition(array $condition, array $stepOutput): bool
    {
        if (empty($condition)) {
            return true;
        }

        $field = $condition['field'] ?? null;
        $operator = $condition['operator'] ?? 'equals';
        $value = $condition['value'] ?? null;

        if ($field === null) {
            return true;
        }

        $actualValue = data_get($stepOutput, $field);

        return match ($operator) {
            'equals', '==' => $actualValue == $value,
            'not_equals', '!=' => $actualValue != $value,
            'true' => $actualValue === true || $actualValue === 'true' || $actualValue === 1,
            'false' => $actualValue === false || $actualValue === 'false' || $actualValue === 0,
            default => $actualValue == $value,
        };
    }

    /**
     * stop (default) | continue | continue_error_output (no handler installed:
     * behaves like continue, as there is nowhere else to route the error).
     */
    private function onErrorMode(Step $step): string
    {
        $config = $step->config ?? [];
        $mode = (string) ($config['on_error'] ?? '');

        if ($mode === '') {
            $continue = filter_var(
                $config['continue_on_fail'] ?? false,
                FILTER_VALIDATE_BOOLEAN,
                FILTER_NULL_ON_FAILURE
            ) ?? false;

            return $continue ? 'continue' : 'stop';
        }

        return in_array($mode, ['stop', 'continue', 'continue_error_output'], true) ? $mode : 'stop';
    }

    private function log(string $level, string $message, array $data = []): void
    {
        try {
            // A savepoint keeps a logging failure from aborting the caller's
            // transaction (PostgreSQL poisons the whole transaction otherwise).
            DB::transaction(function () use ($level, $message, $data) {
                ExecutionLog::create([
                    'execution_id' => $this->execution->id,
                    'step_id' => $data['step_id'] ?? null,
                    'level' => $level,
                    'message' => $message,
                    'data' => $data,
                ]);
            });
        } catch (\Throwable $e) {
            Log::warning('Failed to write execution log: '.$e->getMessage());
        }
    }

    private function completeExecution(string $status, ?string $errorMessage = null): void
    {
        // A run that is already failed was announced once: a retried job must
        // not ring the same bell twice.
        $alreadyFailed = $this->execution->status === 'failed';

        $this->execution->update([
            'status' => $status,
            'completed_at' => now(),
            // Terminal: the cursor has no meaning any more, and leaving it set
            // would make a later retry reuse it and skip the first step.
            'resume_step_id' => null,
            'duration_ms' => $this->execution->started_at
                ? (int) now()->diffInMilliseconds($this->execution->started_at, true)
                : null,
            'error_message' => $errorMessage,
        ]);

        $this->log('info', "Execution {$status}.");

        if ($status === 'failed' && ! $alreadyFailed) {
            app(FailureNotifier::class)->send($this->execution->refresh(), $errorMessage);

            // The per-run alert says "this run failed"; the threshold says "this
            // workflow keeps failing". Both go out on the same channel, and the
            // second is the one that gets somebody to act.
            $workflow = $this->execution->workflow;

            if ($workflow instanceof Workflow) {
                app(FailureThreshold::class)->evaluate($workflow->refresh(), $this->execution->refresh());
            }
        }
    }
}
