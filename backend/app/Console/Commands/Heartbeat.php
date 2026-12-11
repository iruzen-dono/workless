<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

/**
 * Leaves a timestamp the Prometheus scrape can see.
 *
 * The scheduler cannot report its own death — it is the thing that would
 * report. So it writes the time of its last tick into the shared cache every
 * minute, `/api/metrics` exposes it, and the alert lives outside the process:
 * `time() - workless_heartbeat_timestamp > 300` is a dead scheduler, and it is
 * the only way to see one from the outside.
 *
 * It needs a cache store shared by the API and the scheduler — Redis in the
 * shipped stack. With `CACHE_STORE=array` the gauge is always 0 and the alert
 * would fire immediately: do not arm it on such an instance.
 */
class Heartbeat extends Command
{
    public const KEY = 'workless:heartbeat';

    protected $signature = 'workless:heartbeat
        {--show : Print the last recorded tick instead of writing one}';

    protected $description = 'Record that the scheduler is alive, for the /api/metrics gauge.';

    public function handle(): int
    {
        if ($this->option('show')) {
            $beat = cache()->get(self::KEY);

            if ($beat === null) {
                $this->warn('No heartbeat recorded: the scheduler has not ticked since the cache was cleared.');

                return self::SUCCESS;
            }

            $this->line('Last tick: '.now()->setTimestamp((int) $beat)->toDateTimeString());

            return self::SUCCESS;
        }

        // Ten minutes is the shelf life: long enough to survive a slow tick,
        // short enough that a stopped scheduler reads as stopped.
        cache()->put(self::KEY, now()->timestamp, now()->addMinutes(10));

        return self::SUCCESS;
    }
}
