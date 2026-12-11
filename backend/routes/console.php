<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Cron triggers: a schedule row only fires if this command runs every minute.
// `schedule:work` (or the cron entry) is what keeps scheduled workflows alive.
Schedule::command('schedule:check')->everyMinute()->withoutOverlapping();

// Keep a self-hosted database from growing forever.
Schedule::command('workless:purge-executions')->dailyAt('03:15')->withoutOverlapping();

// A worker that dies leaves its execution `running` forever: it holds a
// concurrency slot, freezes the version history and never alerts. Five minutes
// is frequent enough to unblock a workflow quickly, rare enough to be free.
Schedule::command('workless:reap')->everyFiveMinutes()->withoutOverlapping();
