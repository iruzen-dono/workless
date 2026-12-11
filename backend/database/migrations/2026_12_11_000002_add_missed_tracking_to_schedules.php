<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            // What `workless:schedule-health` measured: the first occurrence it
            // should have fired and missed, and how many have piled up since.
            $table->timestamp('missed_since')->nullable()->after('last_error');
            $table->unsignedInteger('missed_count')->default(0)->after('missed_since');
            // The cooldown of the notification, so a dead cron cannot ring every
            // hour forever.
            $table->timestamp('missed_alerted_at')->nullable()->after('missed_count');
        });
    }

    public function down(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            $table->dropColumn(['missed_since', 'missed_count', 'missed_alerted_at']);
        });
    }
};
