<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\ExecutionLog;
use App\Models\Step;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use App\Services\Notifications\FailureNotifier;
use App\Services\StepRunner\AiRunner;
use App\Support\Outbound;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The cheap attacks, closed and kept closed.
 *
 * Three families, one file because they share a single property: each of them
 * is invisible in a functional test — the app works fine while the hole is open.
 *
 * - A redirect is an address change nobody judged. The target guard checks the
 *   URL that was written down; Guzzle follows 3xx by default, so a public host
 *   answering `302 Location: http://169.254.169.254/` walks straight past it.
 * - A browser needs four headers to stop guessing: type, framing, referrer.
 * - `exists:steps,id` is instance-wide: a webhook on a foreign step is an id
 *   enumeration primitive and a graph that starts where it should not.
 */
class HardeningTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    private Team $team;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $this->team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create([
            'team_id' => $this->team->id,
            'user_id' => $this->user->id,
            'role' => 'admin',
        ]);

        Sanctum::actingAs($this->user);
    }

    public function test_a_public_endpoint_answering_a_redirect_is_not_followed(): void
    {
        Http::fake([
            '93.184.216.34/*' => Http::response('', 302, ['Location' => 'http://169.254.169.254/latest/meta-data/']),
        ]);

        $result = (new AiRunner)->run([], [
            'provider' => 'custom',
            'base_url' => 'https://93.184.216.34/v1',
            'model' => 'probe',
            'prompt' => 'hello',
            'api_key' => 'sk-test',
        ]);

        $this->assertFalse($result['success'], 'a redirect must not be read as an answer');

        Http::assertSentCount(1);
        Http::assertNotSent(fn (ClientRequest $request) => str_contains($request->url(), '169.254.169.254'));
    }

    public function test_the_failure_notifier_does_not_follow_a_redirect_either(): void
    {
        $workflow = Workflow::factory()->create([
            'status' => 'active',
            'failure_webhook_url' => 'https://93.184.216.34/hook',
        ]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'status' => 'failed',
            'error_message' => 'boom',
        ]);

        Http::fake([
            '93.184.216.34/*' => Http::response('', 307, ['Location' => 'http://10.0.0.1/steal']),
        ]);

        app(FailureNotifier::class)->send($execution->refresh(), 'boom');

        Http::assertSentCount(1);

        $this->assertTrue(
            ExecutionLog::where('execution_id', $execution->id)
                ->where('message', 'like', '%redirect%')
                ->exists(),
            'the refusal has to be visible in the run log',
        );
    }

    public function test_a_webhook_cannot_be_attached_to_a_step_of_another_workflow(): void
    {
        $mine = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $other = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $foreignStep = Step::factory()->create([
            'workflow_id' => $other->id,
            'step_type' => 'transform',
            'config' => [],
        ]);

        $this->postJson("/api/workflows/{$mine->id}/webhooks", ['step_id' => $foreignStep->id])
            ->assertStatus(422)
            ->assertJsonPath('message', 'This step does not belong to this workflow.');

        $this->assertDatabaseMissing('webhook_triggers', [
            'workflow_id' => $mine->id,
            'step_id' => $foreignStep->id,
        ]);
    }

    public function test_api_responses_carry_the_browser_headers(): void
    {
        $response = $this->get('/api/metrics')->assertOk();

        $response->assertHeader('X-Content-Type-Options', 'nosniff');
        $response->assertHeader('X-Frame-Options', 'DENY');
        $response->assertHeader('Referrer-Policy', 'no-referrer');
    }

    public function test_the_audit_document_carries_a_content_security_policy(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);
        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'status' => 'completed',
        ]);

        $response = $this->get("/api/executions/{$execution->id}/audit.html")->assertOk();

        $response->assertHeader('X-Frame-Options', 'DENY');

        $csp = (string) $response->headers->get('Content-Security-Policy');

        $this->assertStringContainsString("default-src 'none'", $csp);
        $this->assertStringContainsString("frame-ancestors 'none'", $csp);
    }

    public function test_the_outbound_client_never_follows_redirects(): void
    {
        $options = Outbound::client(5)->getOptions();

        $this->assertArrayHasKey('allow_redirects', $options);
        $this->assertFalse($options['allow_redirects'], 'Outbound must refuse to follow a 3xx');
    }

    public function test_the_audit_document_escapes_a_hostile_log_line(): void
    {
        $workflow = Workflow::factory()->create(['workspace_id' => $this->workspace->id]);

        $execution = Execution::factory()->create([
            'workflow_id' => $workflow->id,
            'status' => 'completed',
        ]);

        // The log is rendered in the document; a step output is not. This is the
        // string that reaches the page, so this is the string that must be
        // escaped — a shared audit link anyone can open is the worst place for
        // stored HTML.
        ExecutionLog::create([
            'execution_id' => $execution->id,
            'step_id' => null,
            'level' => 'info',
            'message' => '<script>alert(1)</script>',
            'data' => [],
        ]);

        $html = $this->get("/api/executions/{$execution->id}/audit.html")->assertOk()->getContent();

        $this->assertStringNotContainsString('<script>alert(1)</script>', $html);
        $this->assertStringContainsString('&lt;script&gt;', $html, 'the line has to be escaped, not dropped');
    }
}
