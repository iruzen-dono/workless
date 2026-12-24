<?php

namespace Tests\Feature;

use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Issue #224: the audit pack embeds the pinned definition, and the signed share
 * link serves that document without an account — a step's credentials used to
 * travel with the link. The definition stays (a reader asks what the run held);
 * the values of the secret-bearing keys do not.
 */
class AuditSecretsTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'wl-secret-123';

    public function test_the_audit_document_the_share_link_and_the_run_detail_mask_step_credentials(): void
    {
        $executionId = $this->runWithSecrets();

        $html = $this->get("/api/executions/{$executionId}/audit.html")->assertOk()->getContent();

        $this->assertStringNotContainsString(self::SECRET, $html);
        $this->assertStringNotContainsString('hooks.example/AAA', $html);
        $this->assertStringNotContainsString('123:ABC', $html);
        $this->assertStringNotContainsString('Bearer xyz', $html);
        $this->assertStringContainsString('[redacted]', $html, 'The mask should be visible in the definition.');
        $this->assertStringContainsString('Wait', $html, 'The rest of the definition is still audited.');

        $share = $this->postJson("/api/executions/{$executionId}/audit/share")->assertOk()->json('data.url');
        $path = parse_url($share, PHP_URL_PATH).'?'.parse_url($share, PHP_URL_QUERY);
        $shared = $this->get($path)->assertOk()->getContent();
        $this->assertStringNotContainsString(self::SECRET, $shared);

        $pack = (string) json_encode($this->getJson("/api/executions/{$executionId}/audit")->assertOk()->json());
        $this->assertStringNotContainsString(self::SECRET, $pack);
        $this->assertStringNotContainsString('hooks.example/AAA', $pack);

        $detail = (string) json_encode($this->getJson("/api/executions/{$executionId}")->assertOk()->json('data'));
        $this->assertStringNotContainsString(self::SECRET, $detail, 'The run detail embeds step_results[].step.config too.');
    }

    public function test_a_non_secret_config_value_survives_the_redaction(): void
    {
        $executionId = $this->runWithSecrets();

        $pack = $this->getJson("/api/executions/{$executionId}/audit")->assertOk()->json();
        $definition = $pack['version']['definition'];

        $this->assertSame(0, $definition['steps'][0]['config']['delay_seconds']);
        $this->assertSame('[redacted]', $definition['steps'][0]['config']['api_key']);
    }

    private function runWithSecrets(): int
    {
        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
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
            'config' => [
                'delay_seconds' => 0,
                'api_key' => self::SECRET,
                'webhook_url' => 'https://hooks.example/AAA',
                'bot_token' => '123:ABC',
                'headers' => ['Authorization' => 'Bearer xyz'],
            ],
        ]);

        return (int) $this->postJson("/api/workflows/{$workflow->id}/execute")
            ->assertStatus(201)
            ->json('data.id');
    }
}
