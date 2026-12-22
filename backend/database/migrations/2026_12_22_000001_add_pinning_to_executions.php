<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Keep a run, on purpose.
 *
 * Retention exists so the database does not grow forever, but the engine's whole
 * argument is that a run can be proven: a definition is pinned per execution, two
 * runs compare field by field, a replay re-executes the pinned definition. All of
 * that dies at the retention cutoff, silently, on a schedule — a run someone
 * needed to prove a month later is simply gone.
 *
 * `pinned_at` is the exception that makes the promise keepable: a pinned execution
 * is never purged, and the row says when it was pinned and why.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('executions', function (Blueprint $table) {
            $table->timestamp('pinned_at')->nullable();
            $table->string('pin_note', 255)->nullable();

            // The purge asks `whereNull('pinned_at')` on every run of the command;
            // without an index that is a sequential scan of the whole history, on
            // exactly the table that retention is supposed to keep small.
            $table->index('pinned_at', 'executions_pinned_at_index');
        });
    }

    public function down(): void
    {
        Schema::table('executions', function (Blueprint $table) {
            $table->dropIndex('executions_pinned_at_index');
            $table->dropColumn(['pinned_at', 'pin_note']);
        });
    }
};
