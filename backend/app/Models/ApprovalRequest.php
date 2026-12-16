<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ApprovalRequest extends Model
{
    protected $fillable = [
        'execution_id',
        'step_id',
        'status',
        'message',
        'input_snapshot',
        'approved_by',
        'response_note',
        'responded_at',
        'expires_at',
    ];

    protected function casts(): array
    {
        return [
            'input_snapshot' => 'array',
            'responded_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    /**
     * A pending request always carries its deadline, whoever created it.
     *
     * The dispatcher writes `expires_at` when it pauses a run, but the demo
     * seeder — and any future import or test that builds a row by hand — went
     * straight through `create()`. The reaper only looks at requests that have
     * a deadline, so those waited for ever. The rule lives on the model so that
     * no caller has to remember it.
     */
    protected static function booted(): void
    {
        static::creating(function (ApprovalRequest $request): void {
            if (($request->status ?? 'pending') === 'pending' && $request->expires_at === null) {
                $request->expires_at = now()->addHours((int) config('workless.approval_ttl_hours', 72));
            }
        });
    }

    public function execution(): BelongsTo
    {
        return $this->belongsTo(Execution::class);
    }

    public function step(): BelongsTo
    {
        return $this->belongsTo(Step::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }
}
