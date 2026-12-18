<?php

namespace App\Services\StepRunner;

use App\Support\ConditionEvaluator;

class ConditionRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    public function run(array $input, array $config): array
    {
        $field = $config['field'] ?? '';
        $operator = $config['operator'] ?? 'equals';
        $value = is_string($config['value'] ?? null)
            ? $this->interpolate($config['value'], $input)
            : ($config['value'] ?? null);

        $actualValue = data_get($input, $field);

        $result = ConditionEvaluator::matches($actualValue, $operator, $value);

        return [
            'success' => true,
            'result' => $result,
            'field' => $field,
            'operator' => $operator,
            'expected' => $value,
            'actual' => $actualValue,
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'field', 'label' => 'Field', 'type' => 'text', 'placeholder' => 'data.status', 'help' => 'Le chemin de la valeur à tester, dans ce que l\'étape précédente a produit.'],
            // Every operator the runner reads (minus the in_array pair: their value
            // has to be an array and the field below is text, so offering them
            // would be a choice that can never be true). A select that offers 5 of
            // the 15 made `>=` — the one a health probe needs — unreachable.
            ['key' => 'operator', 'label' => 'Operator', 'type' => 'select', 'options' => ConditionEvaluator::options()],
            ['key' => 'value', 'label' => 'Value', 'type' => 'text', 'placeholder' => 'active'],
        ];
    }
}
