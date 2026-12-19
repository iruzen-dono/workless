<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('assistant_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->unique()->constrained()->cascadeOnDelete();

            // `env` (the instance's WORKLESS_AGENT_* configuration), `agent`
            // (Hermes, Claude Code or an HTTP bridge) or `api` (a provider key).
            $table->string('backend', 16)->default('env');

            // Encrypted JSON (Laravel `encrypted:array` cast): the chosen backend's
            // fields, API keys included. Never serialised.
            $table->text('config')->nullable();

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('assistant_settings');
    }
};
