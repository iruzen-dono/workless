<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The HTML pack is the audit JSON for a human: one self-contained document you
 * can open, print and send. These tests hold the two things that make it worth
 * anything — it carries the real run, and it leaks nothing from another
 * workspace.
 */
class AuditHtmlTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_document_carries_the_run_and_needs_no_script(): void
    {
        [$workflow, $executionId] = $this->seedRun();

        $response = $this->get("/api/executions/{$executionId}/audit.html");

        $response->assertOk();
        $this->assertStringContainsString('text/html', (string) $response->headers->get('Content-Type'));

        $html = $response->getContent();

        $this->assertStringContainsString('Audited', $html, 'The workflow name should be in the document.');
        $this->assertStringContainsString('#'.$executionId, $html, 'The execution id should be in the document.');
        $this->assertStringContainsString('Wait', $html, 'The step label should be in the document.');
        $this->assertStringContainsString('workless.execution.audit/v1', $html, 'The schema version should be printed.');

        // Self-contained: a document that fetches something can be wrong later.
        $this->assertStringNotContainsString('<script', $html);
        $this->assertStringNotContainsString('<link', $html, 'No external stylesheet.');

        // Printable.
        $this->assertStringContainsString('@media print', $html);
    }

    public function test_the_document_hides_another_workspace_run(): void
    {
        [$workflow, $executionId] = $this->seedRun();

        $stranger = User::factory()->create();
        $otherWorkspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $otherWorkspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $stranger->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($stranger);

        $this->get("/api/executions/{$executionId}/audit.html")->assertNotFound();
    }

    public function test_the_document_uses_the_french_words_and_hours_days(): void
    {
        [, $executionId] = $this->seedRun();

        $html = $this->get("/api/executions/{$executionId}/audit.html")->assertOk()->getContent();

        $this->assertStringContainsString('>terminé<', $html, 'The status reads the word the app uses.');
        $this->assertStringNotContainsString('>completed<', $html, 'The API enum does not leak into the document.');

        // A run that waited 72 h on an approval gate: the document used to print "4320 min 0 s".
        $workspaceId = (int) Workflow::query()->firstOrFail()->workspace_id;
        $workflow = Workflow::factory()->create(['workspace_id' => $workspaceId, 'status' => 'active']);
        $version = WorkflowVersion::factory()->create(['workflow_id' => $workflow->id]);

        $completed = now();
        $long = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'workflow_version_id' => $version->id,
            'status' => 'failed',
            'started_at' => $completed->copy()->subDays(4)->subHours(17),
            'completed_at' => $completed,
        ]);

        $longHtml = $this->get("/api/executions/{$long->id}/audit.html")->assertOk()->getContent();

        $this->assertStringContainsString('4 j 17 h', $longHtml);
        $this->assertStringContainsString('>échec<', $longHtml);
        $this->assertStringNotContainsString('min 0 s', $longHtml);
    }

    /**
     * @return array{0: Workflow, 1: int}
     */
    private function seedRun(): array
    {
        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($user);

        $workflow = Workflow::factory()->create([
            'workspace_id' => $workspace->id,
            'name' => 'Audited',
            'status' => 'active',
        ]);

        Step::factory()->create([
            'workflow_id' => $workflow->id,
            'step_type' => 'delay',
            'label' => 'Wait',
            'config' => ['delay_seconds' => 0],
        ]);

        $executionId = (int) $this->postJson("/api/workflows/{$workflow->id}/execute")
            ->assertStatus(201)
            ->json('data.id');

        return [$workflow, $executionId];
    }
}
