<?php

use Carbon\Carbon;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The model now writes `expires_at` on creation, but rows created before
     * that rule — the demo's hand-made approval is the one that showed it —
     * still have no deadline, and the reaper only looks at rows that have one.
     * Backfill them the same way the column's own migration did: from their
     * creation date, with the configured TTL.
     */
    public function up(): void
    {
        $hours = (int) config('workless.approval_ttl_hours', 72);

        DB::table('approval_requests')
            ->where('status', 'pending')
            ->whereNull('expires_at')
            ->orderBy('id')
            ->chunkById(200, function ($rows) use ($hours) {
                foreach ($rows as $row) {
                    DB::table('approval_requests')->where('id', $row->id)->update([
                        'expires_at' => Carbon::parse($row->created_at)->addHours($hours),
                    ]);
                }
            });
    }

    public function down(): void
    {
        // Nothing to undo: the deadline is the rule, not a repair.
    }
};
