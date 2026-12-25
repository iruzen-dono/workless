<?php

namespace Tests\Feature;

use App\Models\Schedule;
use Carbon\CarbonImmutable;
use App\Models\Workflow;
use App\Models\WorkflowVersion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A schedule that stopped firing is silent — which is exactly what a schedule
 * that works looks like. `workless:schedule-health` turns that silence into a
 * number: how many occurrences the cron owed since the last run, and when the
 * first one was.
 *
 * The honest limit is tested too: a schedule that fires on time records
 * nothing, and a stale measurement is cleared the moment it fires again.
 */
class ScheduleHealthTest extends TestCase
{
    use RefreshDatabase;

    private Workflow $workflow;

    protected function setUp(): void
    {
        parent::setUp();

        // Horloge gelée : le cron « 0 2 * * * » ne doit pas dépendre de l'heure
        // du run — entre 02:00 et 02:30 UTC, « il y a 30 min » tombe après
        // l'occurrence du jour et le test voit 1 manque au lieu de 0.
        $this->travelTo(CarbonImmutable::parse('2026-12-20 12:00:00', 'UTC'));

        Http::fake(['93.184.216.34/*' => Http::response('', 200)]);

        $this->workflow = Workflow::factory()->create([
            'status' => 'active',
            'failure_webhook_url' => 'https://93.184.216.34/run',
            'failure_webhook_format' => 'generic',
        ]);

        WorkflowVersion::factory()->create(['workflow_id' => $this->workflow->id]);
    }

    private function schedule(array $overrides = []): Schedule
    {
        return Schedule::create(array_merge([
            'name' => 'Nightly report',
            'workflow_id' => $this->workflow->id,
            'cron_expression' => '0 2 * * *',
            'timezone' => 'UTC',
            'is_active' => true,
            'last_run_at' => now()->subDays(3),
        ], $overrides));
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function hookEvents(): array
    {
        return collect(Http::recorded())
            ->map(fn ($pair) => $pair[0])
            ->filter(fn ($request) => str_contains($request->url(), '93.184.216.34'))
            ->map(fn ($request) => $request->data())
            ->values()
            ->all();
    }

    public function test_a_schedule_that_stopped_is_measured(): void
    {
        $schedule = $this->schedule();

        $this->artisan('workless:schedule-health')->assertSuccessful();

        $schedule->refresh();

        // 02:00 every day, last run three days ago, grace of two minutes: the
        // last three occurrences were owed.
        $this->assertSame(3, $schedule->missed_count);
        $this->assertNotNull($schedule->missed_since);

        // The first miss is the 02:00 that followed the last run — not the run
        // itself, and not today's occurrence if that one is still in grace.
        $this->assertSame('02:00', $schedule->missed_since->format('H:i'));
        $this->assertTrue($schedule->missed_since->between(now()->subDays(4), now()->subDay()));
    }

    public function test_a_schedule_that_fires_on_time_records_nothing(): void
    {
        $schedule = $this->schedule(['last_run_at' => now()->subMinutes(30)]);

        $this->artisan('workless:schedule-health')->assertSuccessful();

        $this->assertSame(0, $schedule->refresh()->missed_count);
    }

    public function test_a_stale_measurement_is_cleared_when_the_schedule_fires_again(): void
    {
        $schedule = $this->schedule(['last_run_at' => now()->subMinutes(30)]);
        $schedule->update(['missed_since' => now()->subDays(4), 'missed_count' => 12]);

        $this->artisan('workless:schedule-health')->assertSuccessful();

        $schedule->refresh();
        $this->assertSame(0, $schedule->missed_count);
        $this->assertNull($schedule->missed_since);
    }

    public function test_notify_rings_the_workflow_webhook_with_the_count(): void
    {
        $schedule = $this->schedule();

        $this->artisan('workless:schedule-health', ['--notify' => true])->assertSuccessful();

        $events = array_values(array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'schedule.missed'));

        $this->assertCount(1, $events);

        $alert = $events[0];
        $this->assertSame($schedule->id, $alert['schedule']['id']);
        $this->assertSame('Nightly report', $alert['schedule']['name']);
        $this->assertSame('0 2 * * *', $alert['schedule']['cron_expression']);
        $this->assertSame(3, $alert['missed']['occurrences']);
        $this->assertSame($this->workflow->name, $alert['workflow']['name']);
    }

    public function test_the_notification_is_cooled_down_for_six_hours(): void
    {
        $schedule = $this->schedule();

        $this->artisan('workless:schedule-health', ['--notify' => true])->assertSuccessful();
        $this->artisan('workless:schedule-health', ['--notify' => true])->assertSuccessful();

        $events = array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'schedule.missed');

        $this->assertCount(1, $events, 'one alert, not one per tick');
        $this->assertNotNull($schedule->refresh()->missed_alerted_at);
    }

    public function test_an_alert_older_than_the_cooldown_rings_again(): void
    {
        $schedule = $this->schedule();
        $schedule->update(['missed_since' => now()->subDays(3), 'missed_alerted_at' => now()->subHours(7)]);

        $this->artisan('workless:schedule-health', ['--notify' => true])->assertSuccessful();

        $events = array_filter($this->hookEvents(), fn ($e) => ($e['event'] ?? null) === 'schedule.missed');

        $this->assertCount(1, $events);
    }

    public function test_a_dry_run_writes_nothing(): void
    {
        $schedule = $this->schedule();

        $this->artisan('workless:schedule-health', ['--dry-run' => true])
            ->expectsOutputToContain('Dry run')
            ->assertSuccessful();

        $this->assertSame(0, $schedule->refresh()->missed_count);
        $this->assertCount(0, $this->hookEvents());
    }

    public function test_an_inactive_schedule_is_ignored(): void
    {
        $schedule = $this->schedule(['is_active' => false]);

        $this->artisan('workless:schedule-health')->assertSuccessful();

        $this->assertSame(0, $schedule->refresh()->missed_count);
    }

    public function test_a_broken_cron_is_left_to_schedule_check(): void
    {
        $schedule = $this->schedule(['cron_expression' => 'not a cron']);

        $this->artisan('workless:schedule-health')->assertSuccessful();

        $this->assertSame(0, $schedule->refresh()->missed_count);
        $this->assertNull($schedule->last_error, 'schedule-health does not touch last_error');
    }
}
