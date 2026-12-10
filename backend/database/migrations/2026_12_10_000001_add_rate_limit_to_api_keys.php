<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A key gets its own requests-per-minute ceiling. Null means "the instance
 * default" (`WORKLESS_RATE_API`, 120): a key minted before this column existed
 * keeps the behaviour it had.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('api_keys', function (Blueprint $table) {
            $table->unsignedInteger('rate_limit')->nullable()->after('permissions');
        });
    }

    public function down(): void
    {
        Schema::table('api_keys', function (Blueprint $table) {
            $table->dropColumn('rate_limit');
        });
    }
};
