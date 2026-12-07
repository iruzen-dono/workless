<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\ExecutionStepResult;
use App\Models\Step;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Contracts\Queue\Job as QueueJob;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Mockery;
use Tests\TestCase;

/**
 * A `delay` longer than a worker can hold is parked, not slept.
 *
 * `docker-compose.yml` gives the worker 600 s: a one-hour delay used to be
 * refused outright (#128); sleeping it would have held a worker for an hour and
 * then been killed by the timeout anyway. The run is now written as `pending`
 * with a wake time, the resume cursor points at the step, and a **new** job is
 * queued with that delay — the wait lives in the database, so a worker restart
 * in between changes nothing.
 */
class DetachedDelayTest extends TestCase
{
    use RefreshDatabase;

    private function workflowWithDelay(int $seconds): Workflow
    {
        $workflow = Workflow::factory()->create(['max_concurrent' => null]);
        Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'delay',
            'config' => ['delay_seconds' => $seconds],
        ]);

        return $workflow;
    }

    private function execution(Workflow $workflow, string $status = 'pending'): Execution
    {
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        return Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => $status,
            'input_data' => ['name' => 'ada'],
            // The factory fills these with random dates; a run that has not
            // finished must not carry one, or the assertions below read faker.
            'started_at' => null,
            'completed_at' => null,
        ]);
    }

    /** Runs the dispatcher as a worker would: a real (non-sync) queue context. */
    private function dispatchAsWorker(Execution $execution): DispatcherJob
    {
        $job = new DispatcherJob($execution);
        $job->job = Mockery::mock(QueueJob::class);
        $job->handle(new StepRunnerService);

        return $job;
    }

    private function stepResult(Execution $execution, Step $step): ?ExecutionStepResult
    {
        return $execution->executionStepResults()->where('step_id', $step->id)->first();
    }

    public function test_a_long_delay_parks_the_run_and_queues_a_new_job(): void
    {
        Bus::fake();
        $workflow = $this->workflowWithDelay(3600);
        $execution = $this->execution($workflow);
        $step = $workflow->steps()->first();

        $this->dispatchAsWorker($execution);

        $execution->refresh();
        $this->assertSame('running', $execution->status, 'a parked run is still running, not failed');
        $this->assertSame($step->id, $execution->resume_step_id, 'the resume cursor points at the delay step');
        $this->assertNull($execution->completed_at, 'a parked run has not completed');

        $result = $this->stepResult($execution, $step);
        $this->assertNotNull($result);
        $this->assertSame('pending', $result->status, 'the step has not run yet');
        $this->assertSame(3600, $result->output_data['_detached_delay']['seconds']);
        $this->assertArrayHasKey('resume_at', $result->output_data['_detached_delay']);

        Bus::assertDispatched(DispatcherJob::class, function (DispatcherJob $job) {
            $delay = $job->delay;

            return $delay !== null
                && abs(now()->diffInSeconds($delay, false) - 3600) <= 2;
        });
    }

    public function test_the_run_continues_when_the_wait_is_over(): void
    {
        Bus::fake();
        $workflow = $this->workflowWithDelay(3600);
        $execution = $this->execution($workflow);
        $step = $workflow->steps()->first();

        // First pass: parked.
        $this->dispatchAsWorker($execution);
        Bus::fake(); // ignore the hand-off from the first pass

        // Two hours later, a worker picks the job up again.
        $this->travel(2)->hours();

        $execution->refresh();
        $this->dispatchAsWorker($execution);

        $execution->refresh();
        $this->assertSame('completed', $execution->status);
        $this->assertNull($execution->resume_step_id);

        $result = $this->stepResult($execution, $step);
        $this->assertSame('completed', $result->status);
        $this->assertSame(3600, $result->output_data['delayed_seconds']);
        $this->assertTrue($result->output_data['detached']);

        // Nothing else was queued: the wait was already paid for.
        Bus::assertNotDispatched(DispatcherJob::class);
    }

    public function test_waking_up_early_hands_the_remainder_back(): void
    {
        Bus::fake();
        $workflow = $this->workflowWithDelay(3600);
        $execution = $this->execution($workflow);
        $step = $workflow->steps()->first();

        $this->dispatchAsWorker($execution);
        Bus::fake();

        // A restarted worker re-delivers the job ten minutes later — before the
        // wake time. The remainder must go back to the queue, not spin.
        $this->travel(10)->minutes();

        $execution->refresh();
        $this->dispatchAsWorker($execution);

        $result = $this->stepResult($execution, $step);
        $this->assertSame('pending', $result->status);
        $this->assertSame('running', $execution->fresh()->status);

        Bus::assertDispatched(DispatcherJob::class, function (DispatcherJob $job) {
            return $job->delay !== null
                && abs(now()->diffInSeconds($job->delay, false) - 3000) <= 2;
        });
    }

    public function test_a_short_delay_still_sleeps_inline(): void
    {
        Bus::fake();
        config(['workless.delay_inline_seconds' => 30]);

        $workflow = $this->workflowWithDelay(1);
        $execution = $this->execution($workflow);
        $step = $workflow->steps()->first();

        $started = microtime(true);
        $this->dispatchAsWorker($execution);
        $elapsed = microtime(true) - $started;

        $execution->refresh();
        $this->assertSame('completed', $execution->status);
        $this->assertGreaterThan(0.9, $elapsed, 'a short delay is slept, not parked');
        $this->assertSame('completed', $this->stepResult($execution, $step)->status);
        Bus::assertNotDispatched(DispatcherJob::class);
    }

    public function test_the_inline_threshold_is_configurable(): void
    {
        Bus::fake();
        config(['workless.delay_inline_seconds' => 10]);

        $workflow = $this->workflowWithDelay(60);
        $execution = $this->execution($workflow);

        $this->dispatchAsWorker($execution);

        Bus::assertDispatched(DispatcherJob::class);
        $this->assertSame('pending', $this->stepResult($execution, $workflow->steps()->first())->status);
    }
}
