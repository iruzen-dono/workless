<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Schedule extends Model
{
    protected $fillable = [
        'name',
        'description',
        'workflow_id',
        'step_id',
        'cron_expression',
        'timezone',
        'is_active',
        'last_run_at',
        'last_error',
        'missed_since',
        'missed_count',
        'missed_alerted_at',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'last_run_at' => 'datetime',
            'missed_since' => 'datetime',
            'missed_count' => 'integer',
            'missed_alerted_at' => 'datetime',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    public function workflow(): BelongsTo
    {
        return $this->belongsTo(Workflow::class);
    }
}
