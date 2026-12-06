<?php

namespace App\Services\StepRunner;

use App\Support\StepBudget;

class DelayRunner implements StepRunnerInterface
{
    public function run(array $input, array $config): array
    {
        // Refused before sleeping: a delay longer than the worker's budget does
        // not wait, it disappears when the process is killed — and the run keeps
        // a signal message instead of the number that caused it.
        if ($over = StepBudget::violation('delay', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $seconds = (int) ($config['delay_seconds'] ?? 0);

        if ($seconds > 0) {
            sleep($seconds);
        }

        return [
            'success' => true,
            'delayed_seconds' => $seconds,
        ];
    }
}
