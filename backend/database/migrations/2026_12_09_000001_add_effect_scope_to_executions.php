<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The namespace an execution's outbound effects belong to.
 *
 * Null for a run somebody started: its id is the namespace. Set for a run the
 * engine created *on behalf of another one* — a replay, or the child of a
 * `sub_workflow` step — to the key of the step that produced it, so the effects
 * of a copy land on the same claims as the original (#155, #156).
 *
 * It lives in a column, not in `input_data`: the payload is written from the
 * request (a webhook body, the `input` of `/execute`), and a client value must
 * never decide which claim a send writes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('executions', function (Blueprint $table) {
            $table->string('effect_scope', 191)->nullable()->after('input_data');
        });
    }

    public function down(): void
    {
        Schema::table('executions', function (Blueprint $table) {
            $table->dropColumn('effect_scope');
        });
    }
};
