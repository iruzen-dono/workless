<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('api_keys', function (Blueprint $table) {
            // The rate limiter's bucket. Copied across rotations so a ceiling
            // bounds the caller and not the secret: rotating a key must not hand
            // a throttled client a fresh window. Null on rows created before this
            // column; they fall back to their id.
            $table->string('rate_bucket', 64)->nullable()->after('key_hash');
        });
    }

    public function down(): void
    {
        Schema::table('api_keys', function (Blueprint $table) {
            $table->dropColumn('rate_bucket');
        });
    }
};
