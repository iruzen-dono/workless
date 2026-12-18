<?php

namespace App\Services\StepRunner;

class TransformRunner implements DescribesConfig, StepRunnerInterface
{
    public function run(array $input, array $config): array
    {
        $operation = $config['operation'] ?? 'json_path';
        $sourceField = $config['source_field'] ?? $config['field'] ?? '';
        $format = $config['format'] ?? '';
        $separator = $config['separator'] ?? ', ';
        $prefix = $config['prefix'] ?? '';
        $suffix = $config['suffix'] ?? '';

        $result = null;

        try {
            switch ($operation) {
                case 'json_path':
                    $result = data_get($input, $sourceField);
                    break;

                case 'concat':
                    $fields = $config['fields'] ?? [];
                    $values = [];
                    foreach ($fields as $field) {
                        $values[] = data_get($input, $field, '');
                    }
                    $result = implode($separator, $values);
                    break;

                case 'format':
                    $template = $config['template'] ?? '';
                    $result = $template;
                    // Replace {{field}} placeholders with actual values
                    foreach ($input as $key => $value) {
                        if (is_string($value) || is_numeric($value)) {
                            $result = str_replace('{{'.$key.'}}', (string) $value, $result);
                        }
                    }
                    break;

                case 'upper':
                    $value = data_get($input, $sourceField, '');
                    $result = is_string($value) ? strtoupper($value) : $value;
                    break;

                case 'lower':
                    $value = data_get($input, $sourceField, '');
                    $result = is_string($value) ? strtolower($value) : $value;
                    break;

                case 'trim':
                    $value = data_get($input, $sourceField, '');
                    $result = is_string($value) ? trim($value) : $value;
                    break;

                case 'prefix_suffix':
                    $value = data_get($input, $sourceField, '');
                    $result = $prefix.(is_string($value) ? $value : '').$suffix;
                    break;

                default:
                    $result = data_get($input, $sourceField);
                    break;
            }

            return [
                'success' => true,
                'result' => $result,
                'operation' => $operation,
                // The dispatcher merges `data` at the root of the next step's
                // input (that is how `{{status}}` follows an http_request).
                // `result` alone stayed outside it, so the `{{result}}` this
                // runner's help tells the user to write was never resolved.
                'data' => ['result' => $result],
            ];
        } catch (\Exception $e) {
            return [
                'success' => false,
                'error' => $e->getMessage(),
            ];
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'operation', 'label' => 'Operation', 'type' => 'select', 'help' => 'Ce qu\'on fait de la valeur. L\'étape suivante lit le résultat sous `result`.', 'options' => [['value' => 'json_path', 'label' => 'Lire un champ'], ['value' => 'concat', 'label' => 'Concaténer des champs'], ['value' => 'format', 'label' => 'Formater un template'], ['value' => 'upper', 'label' => 'Majuscules'], ['value' => 'lower', 'label' => 'Minuscules'], ['value' => 'trim', 'label' => 'Trim'], ['value' => 'prefix_suffix', 'label' => 'Préfixe et suffixe']]],
            ['key' => 'source_field', 'label' => 'Source field', 'type' => 'text', 'placeholder' => 'data.name'],
            ['key' => 'fields', 'label' => 'Fields to join (concat only)', 'type' => 'text', 'placeholder' => 'first_name, last_name'],
            ['key' => 'separator', 'label' => 'Separator (concat only)', 'type' => 'text', 'placeholder' => ', '],
            ['key' => 'template', 'label' => 'Template (format only)', 'type' => 'text', 'placeholder' => 'Hello {{name}}'],
            ['key' => 'prefix', 'label' => 'Prefix (prefix_suffix only)', 'type' => 'text', 'placeholder' => 'Facture '],
            ['key' => 'suffix', 'label' => 'Suffix (prefix_suffix only)', 'type' => 'text', 'placeholder' => ' €'],
        ];
    }
}
