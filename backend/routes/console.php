<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Every `withoutOverlapping()` here is given an explicit window, in minutes.
//
// Laravel's default is 1440 — a *day*. That is harmless for a daily job and
// wrong for a frequent one: a mutex is only released by a clean exit, so a
// container recreated (or a process killed) mid-run leaves the lock behind and
// the command silently never runs again until the day is up. Observed on this
// stack: `workless:heartbeat` had last run 19 hours earlier, its mutex still had
// 4h48 to live, and `workless_heartbeat_timestamp` read 0 — which blinds the
// only alert that can see a dead scheduler. A window slightly above the real
// runtime turns that silent day into one skipped tick.

// Cron triggers: a schedule row only fires if this command runs every minute.
// `schedule:work` (or the cron entry) is what keeps scheduled workflows alive.
Schedule::command('schedule:check')->everyMinute()->withoutOverlapping(2);

// Keep a self-hosted database from growing forever.
Schedule::command('workless:purge-executions')->dailyAt('03:15')->withoutOverlapping(60);

// A worker that dies leaves its execution `running` forever: it holds a
// concurrency slot, freezes the version history and never alerts. Five minutes
// is frequent enough to unblock a workflow quickly, rare enough to be free.
Schedule::command('workless:reap')->everyFiveMinutes()->withoutOverlapping(5);

// `schedule:check` fires what is due; this one reports what was due and never
// happened — a schedule that stopped is silent by nature.
Schedule::command('workless:schedule-health --notify')->hourlyAt(5)->withoutOverlapping(10);

// The only way to see a dead scheduler from the outside: /api/metrics exposes
// this timestamp, and the alert (`time() - workless_heartbeat_timestamp > 300`)
// lives in the scraper, not here. Two minutes, not a day: a heartbeat that
// cannot run is the failure this command exists to report.
Schedule::command('workless:heartbeat')->everyMinute()->withoutOverlapping(2);
