<?php

namespace App\Console\Commands;

use App\Models\AssistantMessage;
use App\Models\Execution;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class PurgeExecutions extends Command
{
    protected $signature = 'workless:purge-executions
                            {--days= : Override the configured retention (0 disables)}
                            {--dry-run : Report what would be deleted}';

    protected $description = 'Delete finished executions and old Assistant messages beyond the retention window.';

    private const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled', 'completed_with_errors'];

    public function handle(): int
    {
        $days = $this->option('days') !== null
            ? (int) $this->option('days')
            : (int) config('workless.retention_days', 30);

        if ($days < 0) {
            $this->error('Retention must be 0 or more days.');

            return self::FAILURE;
        }

        if ($days === 0) {
            $this->info('Retention disabled (0 days): nothing purged.');

            return self::SUCCESS;
        }

        $cutoff = now()->subDays($days);

        $query = Execution::query()
            ->where('created_at', '<', $cutoff)
            // A pinned run is the one exception retention must respect: the
            // engine promises a run can be proven later, and a scheduled DELETE
            // is exactly how that promise was being broken.
            ->whereNull('pinned_at')
            ->whereIn('status', self::TERMINAL_STATUSES);

        // The Assistant conversation is stored too, and grows with every run of
        // questions: the same window applies, otherwise retention says 30 days
        // for runs and "forever" for what was said about them.
        $messages = AssistantMessage::query()->where('created_at', '<', $cutoff);

        // The effect ledger is the fourth table retention created: one row per
        // send, written by the dispatcher. It carries no foreign key, so nothing
        // removes it with the execution — and left alone it grows forever, on
        // executions that no longer exist (#160).
        $claims = DB::table('effect_claims')->where('created_at', '<', $cutoff);

        $count = (clone $query)->count();
        $messageCount = (clone $messages)->count();
        $claimCount = (clone $claims)->count();

        // A pinned run inside the window is why a count can look wrong: say how
        // many were kept on purpose, or the operator wonders where they went.
        $pinnedKept = Execution::query()
            ->where('created_at', '<', $cutoff)
            ->whereNotNull('pinned_at')
            ->count();

        if ($this->option('dry-run')) {
            $this->info("Would delete {$count} execution(s), {$messageCount} assistant message(s) and {$claimCount} effect claim(s) older than {$cutoff->toIso8601String()}.");

            if ($pinnedKept > 0) {
                $this->line("{$pinnedKept} pinned execution(s) would be kept.");
            }

            return self::SUCCESS;
        }

        $claims->delete();
        $query->delete();
        $messages->delete();

        $this->info("Deleted {$count} execution(s), {$messageCount} assistant message(s) and {$claimCount} effect claim(s) older than {$cutoff->toIso8601String()}.");

        if ($pinnedKept > 0) {
            $this->line("{$pinnedKept} pinned execution(s) were kept.");
        }

        return self::SUCCESS;
    }
}
