<?php

use Carbon\Carbon;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('approval_requests', function (Blueprint $table) {
            // An approval nobody answers must not park the run forever: the
            // deadline is written when the request is created, and
            // `workless:reap` fails the run past it.
            $table->timestamp('expires_at')->nullable()->after('responded_at');
        });

        // Pending rows predating the column get the same deadline, counted from
        // their own creation date.
        $hours = (int) env('WORKLESS_APPROVAL_TTL_HOURS', 72);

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
        Schema::table('approval_requests', function (Blueprint $table) {
            $table->dropColumn('expires_at');
        });
    }
};
