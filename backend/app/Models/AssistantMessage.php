<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AssistantMessage extends Model
{
    protected $fillable = [
        'workspace_id',
        'user_id',
        'role',
        'content',
        'data',
        'transport',
        'duration_ms',
        'error',
        'tokens_in',
        'tokens_out',
    ];

    protected function casts(): array
    {
        return [
            'data' => 'array',
            'duration_ms' => 'integer',
            'tokens_in' => 'integer',
            'tokens_out' => 'integer',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
