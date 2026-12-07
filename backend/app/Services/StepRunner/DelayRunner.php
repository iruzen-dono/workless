<?php

namespace App\Services\StepRunner;

class DelayRunner implements DescribesConfig, StepRunnerInterface
{
    /**
     * Sleeps, but only ever for the short delays the dispatcher keeps inline.
     *
     * Anything above `workless.delay_inline_seconds` never reaches this class:
     * `DispatcherJob` parks the run and queues a new job for the wake time, so a
     * one-hour wait costs a row and a delayed job instead of an hour of a
     * worker. The rules live in `App\Support\StepBudget` (`inlineLimit()` and
     * `delayViolation()`), not here.
     */
    public function run(array $input, array $config): array
    {
        $seconds = (int) ($config['delay_seconds'] ?? 0);

        if ($seconds > 0) {
            sleep($seconds);
        }

        return [
            'success' => true,
            'delayed_seconds' => $seconds,
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'delay_seconds', 'label' => 'Delay (secondes)', 'type' => 'number', 'placeholder' => '60', 'help' => 'Jusqu\'à 30 s (WORKLESS_DELAY_INLINE), le worker dort. Au-delà, le run est mis en pause et reprend à l\'heure prévue : le worker est libéré.'],
        ];
    }
}
