<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class ApiKey extends Model
{
    /**
     * Prefix that tells an API key from a Sanctum token before any database
     * lookup: the auth middleware switches on it.
     */
    public const TOKEN_PREFIX = 'wk_';

    protected $fillable = [
        'workspace_id',
        'name',
        'key_hash',
        'last_used_at',
        'expires_at',
        'permissions',
        'rate_limit',
        'rate_bucket',
    ];

    /** The hash is a credential in its own right: never serialise it. */
    protected $hidden = ['key_hash', 'rate_bucket'];

    protected function casts(): array
    {
        return [
            'last_used_at' => 'datetime',
            'expires_at' => 'datetime',
            'permissions' => 'array',
            'rate_limit' => 'integer',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public static function generateToken(): string
    {
        return self::TOKEN_PREFIX.Str::random(48);
    }

    public static function hashToken(string $plaintext): string
    {
        return hash('sha256', $plaintext);
    }

    public function scopeUsable(Builder $query): Builder
    {
        return $query->where(
            fn (Builder $query) => $query->whereNull('expires_at')->orWhere('expires_at', '>', now())
        );
    }

    public function isUsable(): bool
    {
        return $this->expires_at === null || $this->expires_at->isFuture();
    }

    /**
     * Requests per minute this key may make. Null on the column means the
     * instance default, so a key minted before the quota existed keeps working
     * with the same ceiling every other caller had.
     */
    public function quota(): int
    {
        return (int) ($this->rate_limit ?? config('workless.rate_limits.api', 120));
    }

    public function getQuotaAttribute(): int
    {
        return $this->quota();
    }
}
