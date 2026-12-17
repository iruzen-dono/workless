<?php

namespace App\Services\StepRunner;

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

        $result = match ($operator) {
            'equals', '==' => $actualValue == $value,
            'not_equals', '!=' => $actualValue != $value,
            'gt', '>' => $actualValue > $value,
            'gte', '>=' => $actualValue >= $value,
            'lt', '<' => $actualValue < $value,
            'lte', '<=' => $actualValue <= $value,
            'contains' => is_string($actualValue) && str_contains($actualValue, (string) $value),
            'not_contains' => is_string($actualValue) && ! str_contains($actualValue, (string) $value),
            'starts_with' => is_string($actualValue) && str_starts_with($actualValue, (string) $value),
            'ends_with' => is_string($actualValue) && str_ends_with($actualValue, (string) $value),
            'is_empty' => empty($actualValue),
            'is_not_empty' => ! empty($actualValue),
            'in_array' => is_array($value) && in_array($actualValue, $value, true),
            'not_in_array' => is_array($value) && ! in_array($actualValue, $value, true),
            default => false,
        };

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
            ['key' => 'operator', 'label' => 'Operator', 'type' => 'select', 'options' => [
                ['value' => '==', 'label' => '=='],
                ['value' => '!=', 'label' => '!='],
                ['value' => '>', 'label' => '>'],
                ['value' => '>=', 'label' => '>='],
                ['value' => '<', 'label' => '<'],
                ['value' => '<=', 'label' => '<='],
                ['value' => 'contains', 'label' => 'contains'],
                ['value' => 'not_contains', 'label' => 'not_contains'],
                ['value' => 'starts_with', 'label' => 'starts_with'],
                ['value' => 'ends_with', 'label' => 'ends_with'],
                ['value' => 'is_empty', 'label' => 'is_empty'],
                ['value' => 'is_not_empty', 'label' => 'is_not_empty'],
            ]],
            ['key' => 'value', 'label' => 'Value', 'type' => 'text', 'placeholder' => 'active'],
        ];
    }
}
