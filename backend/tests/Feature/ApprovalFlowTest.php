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

class ApprovalFlowTest extends TestCase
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

    public function test_an_approval_step_pauses_the_execution(): void
    {
        $execution = $this->pausedExecution();

        $this->assertSame('paused', $execution->status);

        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();
        $this->assertSame('pending', $approval->status);
        $this->assertSame('Ship invoice #42?', $approval->message);
        $this->assertSame(42, $approval->input_snapshot['invoice_id']);
    }

    public function test_the_approvals_payload_carries_the_names_the_screens_read(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        Sanctum::actingAs($this->user);

        $row = $this->getJson('/api/approvals')->assertOk()->json('data.0');

        $this->assertSame($execution->workflow_id, $row['workflow_id']);
        $this->assertSame($execution->workflow->name, $row['workflow_name']);
        $this->assertSame('Ship the invoice', $row['step_label']);
        $this->assertNotNull($row['requested_at']);
        $this->assertNull($row['note']);
        $this->assertNull($row['responded_by']);

        $pending = $this->getJson('/api/approvals/pending')->assertOk()->json('data.0');

        $this->assertSame($execution->workflow->name, $pending['workflow_name']);
        $this->assertSame('Ship the invoice', $pending['step_label']);

        $answered = $this->postJson("/api/approvals/{$approval->id}/respond", [
            'decision' => 'approved',
            'note' => 'Looks good',
        ])->assertOk()->json('data');

        $this->assertSame($execution->workflow->name, $answered['workflow_name']);
        $this->assertSame('Looks good', $answered['note']);
        $this->assertSame($this->user->name, $answered['responded_by']);
    }

    public function test_approving_resumes_the_execution_and_redispatches_it(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        Sanctum::actingAs($this->user);

        $response = $this->postJson("/api/approvals/{$approval->id}/respond", [
            'decision' => 'approved',
            'note' => 'Looks good',
        ]);

        $response->assertOk();

        $execution->refresh();
        $this->assertSame('running', $execution->status);
        $this->assertNotNull($execution->resumed_at);

        $approval->refresh();
        $this->assertSame('approved', $approval->status);
        $this->assertSame($this->user->id, $approval->approved_by);
        $this->assertSame('Looks good', $approval->response_note);

        Bus::assertDispatched(DispatcherJob::class, fn (DispatcherJob $job) => $job->executionId === $execution->id);
    }

    public function test_after_approval_the_run_finishes_instead_of_asking_again(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        Sanctum::actingAs($this->user);

        $this->postJson("/api/approvals/{$approval->id}/respond", [
            'decision' => 'approved',
        ])->assertOk();

        // The redispatch is faked in setUp(); run the job the way the queue
        // would. What is asserted is the *outcome* of the resumed run, which the
        // dispatch-only test above never observed.
        (new DispatcherJob($execution->refresh()))->handle(new StepRunnerService);

        $execution->refresh();

        $this->assertSame(
            'completed',
            $execution->status,
            'an approved run must finish, not pause on a freshly created request'
        );
        $this->assertSame(1, ApprovalRequest::where('execution_id', $execution->id)->count());
    }

    public function test_rejecting_fails_the_execution_without_redispatching(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        Sanctum::actingAs($this->user);

        $response = $this->postJson("/api/approvals/{$approval->id}/respond", [
            'decision' => 'rejected',
            'note' => 'Wrong amount',
        ]);

        $response->assertOk();

        $execution->refresh();
        $this->assertSame('failed', $execution->status);
        $this->assertStringContainsString('Wrong amount', (string) $execution->error_message);
        $this->assertNotNull($execution->completed_at);

        Bus::assertNotDispatched(DispatcherJob::class);
    }

    public function test_a_request_can_only_be_answered_once(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        Sanctum::actingAs($this->user);

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'approved'])->assertOk();

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'rejected'])->assertStatus(422);
    }

    public function test_another_workspace_cannot_respond(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        $intruder = User::factory()->create();
        $otherWorkspace = Workspace::factory()->create();
        $otherTeam = Team::factory()->create(['workspace_id' => $otherWorkspace->id]);
        TeamMember::factory()->create([
            'team_id' => $otherTeam->id,
            'user_id' => $intruder->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($intruder);

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'approved'])
            ->assertNotFound();

        $this->assertSame('pending', $approval->fresh()->status);
    }

    public function test_an_approval_request_carries_its_deadline(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();

        $this->assertNotNull($approval->expires_at);
        $this->assertSame(72, (int) round($approval->created_at->diffInHours($approval->expires_at)));
    }

    public function test_the_reaper_fails_a_run_whose_approval_expired(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();
        $approval->update(['expires_at' => now()->subHour()]);

        $this->artisan('workless:reap')->assertSuccessful();

        $execution->refresh();
        $this->assertSame('failed', $execution->status);
        $this->assertStringContainsString('expired', (string) $execution->error_message);
        $this->assertNotNull($execution->completed_at);
        $this->assertSame('expired', $approval->refresh()->status);
        $this->assertDatabaseHas('execution_logs', [
            'execution_id' => $execution->id,
            'level' => 'warn',
        ]);
    }

    public function test_the_reaper_leaves_an_unexpired_approval_alone(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();
        $approval->update(['expires_at' => now()->addHour()]);

        $this->artisan('workless:reap')->assertSuccessful();

        $this->assertSame('paused', $execution->refresh()->status);
        $this->assertSame('pending', $approval->refresh()->status);
    }

    public function test_answering_an_expired_request_is_refused_and_stops_the_run(): void
    {
        $execution = $this->pausedExecution();
        $approval = ApprovalRequest::where('execution_id', $execution->id)->firstOrFail();
        $approval->update(['expires_at' => now()->subMinute()]);

        Sanctum::actingAs($this->user);

        $this->postJson("/api/approvals/{$approval->id}/respond", ['decision' => 'approved'])
            ->assertStatus(422);

        $this->assertSame('failed', $execution->refresh()->status);
        $this->assertSame('expired', $approval->refresh()->status);

        Bus::assertNotDispatched(DispatcherJob::class);
    }
}
