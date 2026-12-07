<?php

namespace App\Services\StepRunner;

class LoopRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    public function run(array $input, array $config): array
    {
        // The dispatcher owns the real ceiling (LOOP_HARD_CAP); this one only
        // bounds the step's own declaration.
        $maxIterations = max(1, min(50, (int) ($config['max_iterations'] ?? 3)));
        $currentIteration = (int) ($input['_loop_iteration'] ?? 1);
        $conditionField = $config['condition_field'] ?? '';
        $conditionOperator = $config['condition_operator'] ?? '';
        $conditionValue = is_string($config['condition_value'] ?? null)
            ? $this->interpolate($config['condition_value'], $input)
            : ($config['condition_value'] ?? '');

        // Check condition-based exit (if a condition is configured)
        if (! empty($conditionField) && $currentIteration > 1) {
            $actualValue = data_get($input, $conditionField);
            $conditionMet = false;

            if ($actualValue !== null) {
                switch ($conditionOperator) {
                    case '==':
                        $conditionMet = $actualValue == $conditionValue;
                        break;
                    case '!=':
                        $conditionMet = $actualValue != $conditionValue;
                        break;
                    case '>':
                        $conditionMet = $actualValue > $conditionValue;
                        break;
                    case '<':
                        $conditionMet = $actualValue < $conditionValue;
                        break;
                    case '>=':
                        $conditionMet = $actualValue >= $conditionValue;
                        break;
                    case '<=':
                        $conditionMet = $actualValue <= $conditionValue;
                        break;
                }
            }

            // Condition met: stop looping
            if ($conditionMet) {
                return [
                    'success' => true,
                    'loop_complete' => true,
                    'data' => [
                        '_loop_iteration' => $currentIteration,
                        '_loop_total' => $currentIteration,
                        '_loop_exit_reason' => 'condition_met',
                    ],
                ];
            }
        }

        // Max iterations reached
        if ($currentIteration > $maxIterations) {
            return [
                'success' => true,
                'loop_complete' => true,
                'data' => [
                    '_loop_iteration' => $maxIterations,
                    '_loop_total' => $maxIterations,
                    '_loop_exit_reason' => 'max_iterations',
                ],
            ];
        }

        // Continue looping — increment and pass through
        return [
            'success' => true,
            'loop_complete' => false,
            'data' => [
                '_loop_iteration' => $currentIteration,
                '_loop_total' => $maxIterations,
                '_loop_exit_reason' => 'continuing',
            ],
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'max_iterations', 'label' => 'Max Iterations', 'type' => 'number', 'placeholder' => '3', 'help' => 'Garde-fou : la boucle s\'arrête là même si la condition n\'est jamais vraie.'],
            ['key' => 'condition_field', 'label' => 'Exit Condition Field', 'type' => 'text', 'placeholder' => '(optionnel) data.status'],
            ['key' => 'condition_operator', 'label' => 'Exit Condition Operator', 'type' => 'select', 'options' => [['value' => '', 'label' => 'Aucune'], ['value' => '==', 'label' => '=='], ['value' => '!=', 'label' => '!='], ['value' => '>', 'label' => '>'], ['value' => '<', 'label' => '<']]],
            ['key' => 'condition_value', 'label' => 'Exit Condition Value', 'type' => 'text', 'placeholder' => '(optionnel) done'],
        ];
    }
}
