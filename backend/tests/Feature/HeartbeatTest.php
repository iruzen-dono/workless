<?php

namespace Tests\Feature;

use App\Console\Commands\Heartbeat;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The scheduler cannot report its own death, so it leaves a timestamp and the
 * alert lives in the scraper. If the gauge does not exist, that alert cannot be
 * written — and a dead scheduler stays invisible, which is the whole point of
 * the command.
 */
class HeartbeatTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_metrics_endpoint_exposes_the_last_tick(): void
    {
        cache()->forget(Heartbeat::KEY);

        $this->get('/api/metrics')
            ->assertOk()
            ->assertSee('workless_heartbeat_timestamp 0', false);

        $before = now()->timestamp;
        $this->artisan('workless:heartbeat')->assertSuccessful();

        $shown = $this->get('/api/metrics')->assertOk()->getContent();

        $this->assertMatchesRegularExpression('/^workless_heartbeat_timestamp \d{10}$/m', $shown);
        // Le tick est daté à la seconde : entre l'écriture et la lecture,
        // l'horloge peut avoir tourné — on borne au lieu d'exiger l'égalité.
        preg_match('/^workless_heartbeat_timestamp (\d{10})$/m', $shown, $match);
        $this->assertNotEmpty($match, 'the metrics page carries the heartbeat gauge');
        $this->assertGreaterThanOrEqual($before, (int) $match[1]);
        $this->assertLessThanOrEqual(now()->timestamp, (int) $match[1]);
    }

    public function test_the_show_flag_reports_it_instead_of_writing(): void
    {
        cache()->forget(Heartbeat::KEY);

        $this->artisan('workless:heartbeat', ['--show' => true])
            ->expectsOutputToContain('No heartbeat recorded')
            ->assertSuccessful();

        $this->assertNull(cache()->get(Heartbeat::KEY));
    }
}
