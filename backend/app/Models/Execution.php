<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Execution extends Model
{
    use HasFactory;

    protected $fillable = [
        'workflow_id',
        'workflow_version_id',
        'resume_step_id',
        'triggered_by',
        'status',
        'started_at',
        'completed_at',
        'resumed_at',
        'duration_ms',
        'error_message',
        'input_data',
        'effect_scope',
        'share_secret',
        'pinned_at',
        'pin_note',
    ];

    /**
     * Never serialise the share secret: it is the tail of a URL that grants
     * read access to the run. It is only ever handed out by the endpoint that
     * mints the link, and only to a member of the workspace.
     */
    protected $hidden = ['share_secret'];

    protected function casts(): array
    {
        return [
            'triggered_by' => 'string',
            'status' => 'string',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'resumed_at' => 'datetime',
            'duration_ms' => 'integer',
            'input_data' => 'array',
            'pinned_at' => 'datetime',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /**
     * Runs retention must not touch.
     *
     * A pinned execution is the exception the product promises: the definition is
     * pinned per run, two runs compare field by field, a replay re-executes the
     * pinned definition — none of that survives a purge, so a run someone chose to
     * keep is exempt.
     */
    public function scopePinned(Builder $query): Builder
    {
        return $query->whereNotNull('pinned_at');
    }

    public function workflow(): BelongsTo
    {
        return $this->belongsTo(Workflow::class);
    }

    public function workflowVersion(): BelongsTo
    {
        return $this->belongsTo(WorkflowVersion::class);
    }

    public function executionLogs(): HasMany
    {
        return $this->hasMany(ExecutionLog::class);
    }

    public function executionStepResults(): HasMany
    {
        return $this->hasMany(ExecutionStepResult::class);
    }
}
