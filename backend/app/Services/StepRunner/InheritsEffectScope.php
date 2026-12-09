<?php

namespace App\Services\StepRunner;

/**
 * A runner that starts another execution: it must hand that run the effect
 * namespace of the step that called it, so a replay of the parent does not
 * re-send what the child already sent (#155).
 *
 * `WorkspaceAware` does the same for the tenant; this is the same contract for
 * the effect identity.
 */
interface InheritsEffectScope
{
    public function forEffectScope(?string $scope): static;
}
