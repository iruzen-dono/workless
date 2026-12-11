<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('workflows', function (Blueprint $table) {
            // Off by default: a run that fails alone is a bug, not a storm.
            $table->unsignedSmallInteger('failure_threshold_count')->nullable()->after('failure_webhook_format');
            $table->unsignedSmallInteger('failure_threshold_minutes')->nullable()->after('failure_threshold_count');
            // The cooldown: one alert per window. `null` means "never alerted".
            $table->timestamp('failure_threshold_alerted_at')->nullable()->after('failure_threshold_minutes');
        });
    }

    public function down(): void
    {
        Schema::table('workflows', function (Blueprint $table) {
            $table->dropColumn([
                'failure_threshold_count',
                'failure_threshold_minutes',
                'failure_threshold_alerted_at',
            ]);
        });
    }
};
