<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * How one workspace powers its Assistant.
 *
 * `backend` is one of:
 * - `env`   — the instance's configuration (WORKLESS_AGENT_*): the default,
 *             what an install without any row here has always used;
 * - `agent` — an agent the workspace picked: Hermes CLI, Claude Code CLI, or an
 *             OpenAI-compatible endpoint (the hermes-bridge);
 * - `api`   — a model provider called directly with a key: Claude (Anthropic),
 *             GPT (OpenAI), Gemini or any OpenAI-compatible endpoint.
 *
 * The key material lives in `config` (encrypted cast) and is never serialised:
 * the API only ever answers whether a key is stored.
 */
class AssistantSetting extends Model
{
    protected $fillable = ['workspace_id', 'backend', 'config'];

    protected $hidden = ['config'];

    protected function casts(): array
    {
        return [
            'config' => 'encrypted:array',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }
}
