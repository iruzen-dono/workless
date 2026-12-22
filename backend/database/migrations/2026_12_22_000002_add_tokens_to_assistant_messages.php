<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What a question cost.
 *
 * The provider already answers with `usage` — prompt and completion tokens —
 * and the Assistant threw it away: the conversation recorded a duration and a
 * transport, never a price. `tokens_in` / `tokens_out` keep it, so a workspace
 * can see what its questions consume and a provider key stops being a blank
 * cheque.
 *
 * Nullable on purpose: an agent CLI (Hermes, Claude Code) does not report
 * usage, and a message written before this column has none. NULL means "not
 * measured", which is different from zero.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('assistant_messages', function (Blueprint $table) {
            $table->unsignedInteger('tokens_in')->nullable();
            $table->unsignedInteger('tokens_out')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('assistant_messages', function (Blueprint $table) {
            $table->dropColumn(['tokens_in', 'tokens_out']);
        });
    }
};
