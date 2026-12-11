<?php

namespace App\Console\Commands;

use App\Jobs\DispatcherJob;
use App\Models\Execution;
use App\Models\Schedule;
use App\Services\WorkflowSnapshot;
use Cron\CronExpression;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

class CheckSchedules extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'schedule:check';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Check all active schedules and dispatch workflows whose cron expression matches the current time.';

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        $this->info('Checking schedules...');

        $now = Carbon::now();
        $schedules = Schedule::where('is_active', true)
            ->with('workflow')
            ->get();

        $dispatched = 0;
        $failed = 0;

        foreach ($schedules as $schedule) {
            if (! $schedule->workflow) {
                $this->warn("Schedule #{$schedule->id} has no associated workflow, skipping.");

                continue;
            }

            try {
                $cron = new CronExpression($schedule->cron_expression);
                $timezone = $schedule->timezone ?: 'UTC';
                $scheduleTime = Carbon::now($timezone);

                // It parsed this tick: clear an error a previous run recorded.
                if ($schedule->last_error !== null) {
                    $schedule->update(['last_error' => null]);
                }

                if (! $cron->isDue($scheduleTime)) {
                    continue;
                }

                // Check if there's already an execution triggered by this schedule within the last minute
                $recentExecution = Execution::where('workflow_id', $schedule->workflow_id)
                    ->where('triggered_by', 'schedule')
                    ->where('created_at', '>=', Carbon::now()->subMinute())
                    ->exists();

                if ($recentExecution) {
                    $this->line("Schedule #{$schedule->id}: workflow already triggered recently, skipping.");

                    continue;
                }

                $version = app(WorkflowSnapshot::class)->pin($schedule->workflow);

                $execution = Execution::create([
                    'workflow_id' => $schedule->workflow->id,
                    'workflow_version_id' => $version?->id,
                    'triggered_by' => 'schedule',
                    'status' => 'pending',
                    'input_data' => [],
                ]);

                // Update last_run_at, and clear any miss the health check had
                // recorded: the schedule is firing again.
                $schedule->update([
                    'last_run_at' => $now,
                    'missed_since' => null,
                    'missed_count' => 0,
                    'missed_alerted_at' => null,
                ]);

                // Dispatch the execution job
                DispatcherJob::dispatch($execution);

                $this->info("Dispatched workflow #{$schedule->workflow->id} (schedule #{$schedule->id})");
                $dispatched++;
            } catch (\Exception $e) {
                $schedule->update(['last_error' => $e->getMessage()]);
                $failed++;
                $this->error("Schedule #{$schedule->id} is broken and will not fire: {$e->getMessage()}");
            }
        }

        if ($failed > 0) {
            $this->error("{$failed} active schedule(s) could not be parsed and will not fire. Fix or disable them.");

            return self::FAILURE;
        }

        $this->info("Done. Dispatched {$dispatched} workflow(s).");

        return self::SUCCESS;
    }
}
