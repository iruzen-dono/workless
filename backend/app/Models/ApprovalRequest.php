<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ApprovalRequest extends Model
{
    /**
     * The field names the approvals screens read (web and desktop): the
     * workflow and step they belong to, when the request was raised, who
     * answered it and the note they left. They are aliases over the stored
     * columns and relations — see the accessors below.
     */
    protected $appends = [
        'workflow_id',
        'workflow_name',
        'step_label',
        'requested_at',
        'responded_by',
        'note',
    ];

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

    /**
     * `workflow_id` / `workflow_name`: the workflow behind the request.
     *
     * The pages used to read these names straight off the payload while the
     * API only sent `execution.workflow_id` — history printed `#undefined`.
     * They live on the model so every endpoint answering an approval request
     * (index, pending, respond) carries the same shape. Eager-load
     * `execution.workflow` to avoid a query per row.
     */
    protected function workflowId(): Attribute
    {
        return Attribute::make(get: function (): ?int {
            $execution = $this->execution;

            return $execution instanceof Execution ? $execution->workflow_id : null;
        });
    }

    protected function workflowName(): Attribute
    {
        return Attribute::make(get: function (): ?string {
            $execution = $this->execution;

            if (! $execution instanceof Execution) {
                return null;
            }

            $workflow = $execution->workflow;

            return $workflow instanceof Workflow ? $workflow->name : null;
        });
    }

    /** `step_label`: the label of the step that asked. */
    protected function stepLabel(): Attribute
    {
        return Attribute::make(get: function (): ?string {
            $step = $this->step;

            return $step instanceof Step ? $step->label : null;
        });
    }

    /** `requested_at`: the same instant as `created_at`, in the name the screen uses. */
    protected function requestedAt(): Attribute
    {
        return Attribute::make(get: fn (): ?string => $this->created_at?->toIso8601String());
    }

    /** `responded_by`: the name of the person who answered, not their id. */
    protected function respondedBy(): Attribute
    {
        return Attribute::make(get: function (): ?string {
            $approver = $this->approver;

            return $approver instanceof User ? $approver->name : null;
        });
    }

    /** `note`: the answer note (`response_note` is the stored column). */
    protected function note(): Attribute
    {
        return Attribute::make(get: fn (): ?string => $this->response_note);
    }
}
