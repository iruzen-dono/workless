<?php

namespace Tests\Feature;

use App\Models\Execution;
use App\Models\Schedule;
use App\Models\Workflow;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The scrape target has to be readable without a token (a Prometheus server has
 * none) and has to stay aggregate: no workspace name, no workflow name.
 */
class MetricsTest extends TestCase
{
    use RefreshDatabase;

    public function test_metrics_expose_counts_without_authentication(): void
    {
        Workflow::factory()->count(2)->create(['status' => 'active']);
        Workflow::factory()->create(['status' => 'draft']);

        Execution::factory()->count(3)->create(['status' => 'completed']);
        Execution::factory()->create(['status' => 'failed']);

        Schedule::create([
            'workflow_id' => Workflow::factory()->create()->id,
            'cron_expression' => '* * * * *',
            'is_active' => true,
        ]);

        $response = $this->get('/api/metrics')->assertOk();

        $this->assertStringStartsWith('text/plain', (string) $response->headers->get('Content-Type'));

        $body = $response->getContent();

        // Expected values come from the database, not from a hardcoded number:
        // the point is that the metric mirrors the rows, whatever the factories
        // decided to create.
        $this->assertStringContainsString('workless_up 1', $body);
        $this->assertStringContainsString('workless_workflows_total{status="active"} '.Workflow::where('status', 'active')->count(), $body);
        $this->assertStringContainsString('workless_workflows_total{status="draft"} '.Workflow::where('status', 'draft')->count(), $body);
        $this->assertStringContainsString('workless_executions_total{status="completed"} '.Execution::where('status', 'completed')->count(), $body);
        $this->assertStringContainsString('workless_executions_total{status="failed"} '.Execution::where('status', 'failed')->count(), $body);
        $this->assertStringContainsString('workless_schedules_total{is_active="active"} '.Schedule::where('is_active', true)->count(), $body);
        $this->assertStringContainsString('workless_queue_pending ', $body);
        $this->assertStringContainsString('workless_queue_failed ', $body);
    }

    public function test_completed_runs_are_reported_as_a_duration_histogram(): void
    {
        Execution::factory()->create(['status' => 'completed', 'duration_ms' => 250]);
        Execution::factory()->create(['status' => 'completed', 'duration_ms' => 1200]);
        Execution::factory()->create(['status' => 'completed_with_errors', 'duration_ms' => 8000]);
        // A failed run's duration measures how long the failure took, and a
        // still-running one has no duration yet: neither belongs in the p95.
        Execution::factory()->create(['status' => 'failed', 'duration_ms' => 50]);
        Execution::factory()->create(['status' => 'completed', 'duration_ms' => null]);

        $body = $this->get('/api/metrics')->assertOk()->getContent();

        $this->assertStringContainsString('workless_execution_duration_seconds_bucket{le="0.1"} 0', $body);
        $this->assertStringContainsString('workless_execution_duration_seconds_bucket{le="0.5"} 1', $body);
        $this->assertStringContainsString('workless_execution_duration_seconds_bucket{le="5"} 2', $body);
        $this->assertStringContainsString('workless_execution_duration_seconds_bucket{le="15"} 3', $body);
        $this->assertStringContainsString('workless_execution_duration_seconds_bucket{le="+Inf"} 3', $body);
        $this->assertStringContainsString('workless_execution_duration_seconds_sum 9.450', $body);
        $this->assertStringContainsString('workless_execution_duration_seconds_count 3', $body);
    }

    public function test_the_duration_histogram_is_monotonic_across_buckets(): void
    {
        Execution::factory()->create(['status' => 'completed', 'duration_ms' => 7000]);

        $body = $this->get('/api/metrics')->getContent();

        preg_match_all('/workless_execution_duration_seconds_bucket\{le="([^"]+)"\} (\d+)/', $body, $matches, PREG_SET_ORDER);

        $previous = -1;

        foreach ($matches as [, $le, $count]) {
            $this->assertGreaterThanOrEqual($previous, (int) $count, "bucket {$le} is lower than the one before it");
            $previous = (int) $count;
        }

        $this->assertNotEmpty($matches, 'the histogram has to be exported');
    }

    public function test_metrics_do_not_leak_names(): void
    {
        Workflow::factory()->create(['name' => 'Secret payroll sync', 'status' => 'active']);

        $body = $this->get('/api/metrics')->assertOk()->getContent();

        $this->assertStringNotContainsString('Secret payroll sync', $body);
    }

    public function test_the_code_step_flag_is_reported(): void
    {
        config(['workless.code_step.enabled' => false]);
        $this->assertStringContainsString('workless_code_step_enabled 0', $this->get('/api/metrics')->getContent());

        config(['workless.code_step.enabled' => true]);
        $this->assertStringContainsString('workless_code_step_enabled 1', $this->get('/api/metrics')->getContent());
    }

    public function test_the_scrape_route_is_rate_limited_per_ip(): void
    {
        for ($i = 0; $i < 60; $i++) {
            $this->get('/api/metrics')->assertOk();
        }

        $throttled = $this->get('/api/metrics');

        $throttled->assertStatus(429);
        $this->assertNotNull($throttled->headers->get('Retry-After'));
    }

    public function test_the_rate_limit_is_configurable(): void
    {
        config(['workless.metrics.rate_limit' => 2]);

        $this->get('/api/metrics')->assertOk();
        $this->get('/api/metrics')->assertOk();
        $this->get('/api/metrics')->assertStatus(429);
    }

    public function test_metrics_can_be_turned_off(): void
    {
        config(['workless.metrics.enabled' => false]);

        $this->get('/api/metrics')->assertNotFound();
    }
}
