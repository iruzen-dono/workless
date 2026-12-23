<?php

namespace Tests\Feature;

use App\Jobs\DispatcherJob;
use App\Models\ApprovalRequest;
use App\Models\Execution;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Models\Workspace;
use App\Services\StepRunner\StepRunnerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * What happens to an approval once its run is gone.
 *
 * A `pending` request is not a lease on the run: the run has to still be
 * waiting. Cancelling a paused run used to leave the request pending, so a
 * click on Approve resurrected a run the user had stopped, and the reaper
 * later turned that cancelled run into a failure.
 */
class ApprovalLifecycleTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Workspace $workspace;

    protected function setUp(): void
    {
        parent::setUp();

        Bus::fake();

        $this->user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $this->user->id,
            'role' => 'admin',
        ]);
    }

    private function pausedExecution(): Execution
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);
        Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'approval',
            'label' => 'Ship the invoice',
            'config' => ['message' => 'Ship invoice #42?'],
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'triggered_by' => 'manual',
            'status' => 'pending',
            'input_data' => ['invoice_id' => 42],
        ]);

        (new DispatcherJob($execution))->handle(new StepRunnerService);

        return $execution->refresh();
    }

    public function test_cancelling_a_paused_run_closes_its_pending_request(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        $this->assertSame('pending', $approval->status);

        Sanctum::actingAs($this->user);

        $this->postJson("/api/executions/{$execution->id}/cancel")->assertOk();

        $this->assertSame('cancelled', $execution->refresh()->status);
        $this->assertSame('cancelled', $approval->refresh()->status);
        $this->assertNotNull($approval->responded_at);
    }

    public function test_answering_after_a_cancel_is_refused_and_does_not_wake_the_run(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        Sanctum::actingAs($this->user);

        $this->postJson("/api/executions/{$execution->id}/cancel")->assertOk();

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'approved'])
            ->assertStatus(422)
            ->assertJsonPath('message', 'This request was cancelled: the run stopped before anyone answered.');

        $this->assertSame('cancelled', $execution->refresh()->status);
        $this->assertSame('cancelled', $approval->refresh()->status);
        Bus::assertNotDispatched(DispatcherJob::class);
    }

    public function test_a_pending_request_left_on_a_cancelled_run_does_not_resurrect_it(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        // The state a cancel used to leave behind: run cancelled, request pending.
        $execution->update(['status' => 'cancelled', 'completed_at' => now()]);

        Sanctum::actingAs($this->user);

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'approved'])
            ->assertStatus(422);

        $this->assertSame('cancelled', $execution->refresh()->status);
        Bus::assertNotDispatched(DispatcherJob::class);
    }

    public function test_the_reaper_does_not_fail_a_cancelled_run_over_an_expired_request(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        $execution->update(['status' => 'cancelled', 'completed_at' => now()]);
        $approval->update(['expires_at' => now()->subHours(2)]);

        $this->artisan('workless:reap')->assertSuccessful();

        $this->assertSame('cancelled', $execution->refresh()->status);
        $this->assertNull($execution->error_message);
        $this->assertSame('pending', $approval->refresh()->status, 'a dead run is not an expiry');
    }

    public function test_rejecting_a_request_closes_the_run_out(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        // Pausing wrote a duration (completeExecution('paused')). A rejection
        // has to close it out — same as the expiry and the reaper — instead of
        // leaving the value the pause left behind.
        $execution->update(['duration_ms' => 1]);

        Sanctum::actingAs($this->user);

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'rejected', 'note' => 'Non'])
            ->assertOk();

        $execution->refresh();

        $this->assertSame('failed', $execution->status);
        $this->assertNull($execution->resume_step_id);
        $this->assertNotSame(1, $execution->duration_ms, 'the rejected run is closed out like any other');
        $this->assertSame('rejected', $approval->refresh()->status);
        Bus::assertNotDispatched(DispatcherJob::class);
    }

    public function test_a_request_created_by_hand_still_carries_a_deadline(): void
    {
        $execution = $this->pausedExecution();

        // The demo seeder and any direct create() go this way — no expires_at.
        $handMade = ApprovalRequest::create([
            'execution_id' => $execution->id,
            'step_id' => Step::where('workflow_id', $execution->workflow_id)->firstOrFail()->id,
            'status' => 'pending',
            'message' => 'Hand made',
        ]);

        $this->assertNotNull($handMade->expires_at);
        $this->assertTrue($handMade->expires_at->isFuture());
        $this->assertSame(72, (int) round($handMade->created_at->diffInHours($handMade->expires_at)));
    }

    public function test_a_hand_made_request_without_deadline_is_reaped_once_expired(): void
    {
        $execution = $this->pausedExecution();

        $handMade = ApprovalRequest::create([
            'execution_id' => $execution->id,
            'step_id' => Step::where('workflow_id', $execution->workflow_id)->firstOrFail()->id,
            'status' => 'pending',
            'message' => 'Hand made',
        ]);

        $handMade->update(['expires_at' => now()->subMinute()]);

        $this->artisan('workless:reap')->assertSuccessful();

        $this->assertSame('failed', $execution->refresh()->status);
        $this->assertSame('expired', $handMade->refresh()->status);
    }
}
