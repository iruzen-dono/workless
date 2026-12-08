<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A replayed step is a new row in `steps`: the copy exists so the old graph can
 * run against the current engine. Nothing linked it back — which is exactly
 * what makes a replay unable to recognise an effect its source already had.
 *
 * The column points at the step the copy was made from, in the *root*
 * workflow, so the effect key survives one or more replays.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('steps', function (Blueprint $table) {
            $table->unsignedBigInteger('source_step_id')->nullable()->after('workflow_id');
            $table->index('source_step_id');
        });
    }

    public function down(): void
    {
        Schema::table('steps', function (Blueprint $table) {
            $table->dropIndex(['source_step_id']);
            $table->dropColumn('source_step_id');
        });
    }
};
