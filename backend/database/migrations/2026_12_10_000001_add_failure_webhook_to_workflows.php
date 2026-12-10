<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Where a failed run announces itself.
 *
 * Per workflow, not per workspace: a nightly report that breaks matters, a
 * scratch graph being built does not. Two columns keep the feature honest —
 * a URL and the shape of the body (Slack and Discord want their own key).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('workflows', function (Blueprint $table) {
            $table->string('failure_webhook_url', 2048)->nullable()->after('max_concurrent');
            $table->string('failure_webhook_format', 20)->default('generic')->after('failure_webhook_url');
        });
    }

    public function down(): void
    {
        Schema::table('workflows', function (Blueprint $table) {
            $table->dropColumn(['failure_webhook_url', 'failure_webhook_format']);
        });
    }
};
