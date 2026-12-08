<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per outbound effect that actually left the machine.
 *
 * The key is `root execution : step : pass`, and the row is written **after**
 * the runner reported success — "already done", never "already tried", so a
 * retry after a failure still sends and a replay does not.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('effect_claims', function (Blueprint $table) {
            $table->id();
            $table->string('effect_key', 191)->unique();
            $table->string('kind', 32);
            $table->unsignedBigInteger('execution_id')->nullable()->index();
            $table->unsignedBigInteger('step_id')->nullable()->index();
            $table->unsignedInteger('pass')->default(1);
            $table->timestamp('created_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('effect_claims');
    }
};
