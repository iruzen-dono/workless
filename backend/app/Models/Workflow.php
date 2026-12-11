<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Workflow extends Model
{
    use HasFactory;

    protected $fillable = [
        'workspace_id',
        'name',
        'description',
        'status',
        'tags',
        'max_concurrent',
        'failure_webhook_url',
        'failure_webhook_format',
        'failure_threshold_count',
        'failure_threshold_minutes',
        'failure_threshold_alerted_at',
    ];

    protected function casts(): array
    {
        return [
            'status' => 'string',
            'tags' => 'array',
            'max_concurrent' => 'integer',
            'failure_threshold_count' => 'integer',
            'failure_threshold_minutes' => 'integer',
            'failure_threshold_alerted_at' => 'datetime',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /**
     * Content revision of the graph: workflow fields + steps + connections.
     * Two clients that loaded the same rev write against the same graph.
     */
    public function revision(): string
    {
        $payload = [
            'id' => $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'status' => $this->status,
            'tags' => $this->tags,
            'steps' => $this->steps()->orderBy('id')->get([
                'id', 'step_type', 'config', 'label', 'position_x', 'position_y',
            ])->toArray(),
            'connections' => $this->stepConnections()->orderBy('id')->get([
                'id', 'source_step_id', 'target_step_id', 'source_port', 'target_port',
                'condition_expression', 'type',
            ])->toArray(),
        ];

        return hash('sha256', (string) json_encode($payload));
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function versions(): HasMany
    {
        return $this->hasMany(WorkflowVersion::class);
    }

    public function steps(): HasMany
    {
        return $this->hasMany(Step::class);
    }

    public function stepConnections(): HasMany
    {
        return $this->hasMany(StepConnection::class);
    }

    public function executions(): HasMany
    {
        return $this->hasMany(Execution::class);
    }

    public function webhookTriggers(): HasMany
    {
        return $this->hasMany(WebhookTrigger::class);
    }

    public function schedules(): HasMany
    {
        return $this->hasMany(Schedule::class);
    }
}
