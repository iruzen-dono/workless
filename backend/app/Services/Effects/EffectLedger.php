<?php

namespace App\Services\Effects;

use App\Models\Execution;
use App\Models\Step;
use Illuminate\Support\Facades\DB;

/**
 * Remembers the outbound effects that already succeeded, so a replay does not
 * repeat them.
 *
 * The identity of an effect is not the row that runs it. A replay materialises
 * the pinned definition into a throwaway workflow: new step ids, a new
 * execution, and yet the same mail. What makes it the same effect is the
 * **root** execution and the step it was copied from (`steps.source_step_id`),
 * plus the pass — a loop body runs its step several times and each pass is its
 * own effect.
 *
 * A claim is written only after the runner reports success. That is the whole
 * point: "already done", not "already tried". A retry after a provider refused
 * finds no claim and sends again; a replay of a run that succeeded does.
 */
final class EffectLedger
{
    /**
     * `root execution : step : pass` — the identity that survives a replay.
     */
    public function keyFor(Execution $execution, Step $step, int $pass): string
    {
        // The namespace lives in a column, never in `input_data`: a webhook body
        // can carry any key it likes, and a client value must not decide which
        // claim a send writes (#156). A replay and a sub-workflow child inherit
        // the namespace of the step that produced them (#155).
        $namespace = $execution->effect_scope ?: (string) $execution->id;
        $stepKey = (int) ($step->source_step_id ?? $step->id);

        return $namespace.':'.$stepKey.':'.$pass;
    }

    /**
     * Null when the effect still has to happen, or the sentence that says where
     * it happened. The sentence carries the key: an operator reading a skipped
     * step must be able to tell why nothing left the machine.
     */
    public function performedBy(string $key): ?string
    {
        $row = DB::table('effect_claims')->where('effect_key', $key)->first();

        if ($row === null) {
            return null;
        }

        return sprintf(
            'Skipped: this effect was already performed by execution #%d (step #%d, pass %d, key %s). '
            .'Nothing was sent again.',
            (int) $row->execution_id,
            (int) $row->step_id,
            (int) $row->pass,
            $key,
        );
    }

    /**
     * Records the claim of an effect that just succeeded. Idempotent by itself:
     * the unique index is the authority, a second write is not an error.
     */
    public function record(string $key, string $kind, Execution $execution, Step $step, int $pass): void
    {
        DB::table('effect_claims')->insertOrIgnore([
            'effect_key' => $key,
            'kind' => $kind,
            'execution_id' => $execution->id,
            'step_id' => $step->id,
            'pass' => $pass,
            'created_at' => now(),
        ]);
    }
}
