<?php

namespace App\Console\Commands;

use App\Models\Schedule;
use App\Models\Workflow;
use App\Services\Notifications\FailureNotifier;
use Carbon\Carbon;
use Cron\CronExpression;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Reports schedules that stopped firing.
 *
 * `schedule:check` dispatches what is due; it says nothing about what should
 * have been due and was not. A schedule whose workflow was archived, whose
 * timezone is wrong, or which stopped firing while the scheduler was down is
 * silent — and silence is exactly what a scheduled job looks like when it
 * works. This command turns the silence into a number: how many occurrences
 * should have fired since the last run, and when the first one was.
 *
 * The honest limit: if the scheduler itself is dead, this command does not run
 * either. What it catches is (a) an individual schedule that stopped while the
 * scheduler runs, and (b) the whole gap, measured on the first tick after the
 * scheduler comes back — which is when someone can still act.
 */
class ScheduleHealth extends Command
{
    protected $signature = 'workless:schedule-health
        {--notify : Ring the workflow\'s failure webhook when a schedule has missed its runs}
        {--dry-run : Report without writing}';

    protected $description = 'Report active schedules that stopped firing: count the occurrences they should have run since their last run.';

    /** The scheduler ticks every minute; below this, a miss is not a miss yet. */
    private const GRACE_MINUTES = 2;

    /** `* * * * *` on a schedule that last ran a month ago: stop counting. */
    private const MAX_OCCURRENCES = 1000;

    public function handle(): int
    {
        $now = Carbon::now();
        $grace = $now->copy()->subMinutes(self::GRACE_MINUTES);
        $dry = (bool) $this->option('dry-run');

        $schedules = Schedule::where('is_active', true)->with('workflow')->get();

        $rows = [];
        $missed = 0;

        foreach ($schedules as $schedule) {
            $workflow = $schedule->workflow;

            if (! $workflow instanceof Workflow) {
                continue;
            }

            try {
                $cron = new CronExpression($schedule->cron_expression);
            } catch (\Exception) {
                // A cron that does not parse is already reported by
                // `schedule:check` (it writes `last_error`); do not double-talk.
                continue;
            }

            // `getNextRunDate()` takes the zone as a string in this version of
            // dragonmantank/cron-expression, not as a DateTimeZone.
            $timezone = $schedule->timezone ?: 'UTC';
            $from = ($schedule->last_run_at ?? $schedule->created_at ?? $now)->copy()->setTimezone($timezone);

            // Every occurrence strictly after the last run, up to the grace
            // window: those are the runs the scheduler owed and did not deliver.
            $occurrences = 0;
            $first = null;
            $cursor = $cron->getNextRunDate($from->toDateTime(), 0, false, $timezone);

            while ($occurrences < self::MAX_OCCURRENCES) {
                $at = Carbon::instance($cursor);

                if ($at->gt($grace)) {
                    break;
                }

                $first ??= $at;
                $occurrences++;
                $cursor = $cron->getNextRunDate($cursor, 0, false, $timezone);
            }

            if ($occurrences === 0) {
                // Firing again, or nothing was due: a previous measurement is
                // stale and must not stay on the row.
                if (! $dry && ($schedule->missed_count > 0 || $schedule->missed_since !== null)) {
                    $schedule->update([
                        'missed_since' => null,
                        'missed_count' => 0,
                        'missed_alerted_at' => null,
                    ]);
                }

                continue;
            }

            /** @var Carbon|null $lastRun */
            $lastRun = $schedule->last_run_at;

            $missed++;
            $rows[] = [
                $schedule->id,
                $schedule->name,
                $schedule->cron_expression,
                $lastRun?->toDateTimeString() ?? 'never',
                $occurrences,
                $first?->toDateTimeString(),
            ];

            if ($dry) {
                continue;
            }

            /** @var Carbon|null $since */
            $since = $schedule->missed_since ?? $first;

            $schedule->update([
                'missed_since' => $since,
                'missed_count' => $occurrences,
            ]);

            Log::warning("Schedule #{$schedule->id} ({$schedule->name}) missed {$occurrences} occurrence(s), the first at {$first?->toDateTimeString()}.");

            if (! $this->option('notify')) {
                continue;
            }

            // One alert per six hours at most: a cron that has been dead for a
            // week must not send 168 messages about it.
            $cooldown = now()->subHours(6);

            /** @var Carbon|null $alertedAt */
            $alertedAt = $schedule->missed_alerted_at;

            if ($alertedAt !== null && $alertedAt->gte($cooldown)) {
                continue;
            }

            app(FailureNotifier::class)->sendMissedSchedule(
                $workflow,
                $schedule,
                $since,
                $occurrences,
            );

            $schedule->update(['missed_alerted_at' => now()]);
        }

        if ($rows === []) {
            $this->info('All '.$schedules->count().' active schedule(s) are firing.');

            return self::SUCCESS;
        }

        $this->table(['id', 'name', 'cron', 'last run', 'missed', 'since'], $rows);

        $this->warn("{$missed} schedule(s) missed runs.");
        $this->line($dry ? 'Dry run: nothing was written.' : 'Recorded on the schedules; `--notify` rings the workflow webhook.');

        return self::SUCCESS;
    }
}
