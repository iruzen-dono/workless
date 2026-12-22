<?php

namespace App\Services\StepRunner;

/**
 * Shared prompt/message templating for step runners.
 *
 * Replaces {{path.to.value}} with the matching value from the step input and
 * {{input}} with the step's payload — the bare `text` when that is all there
 * is, the whole input as JSON once a step has produced something.
 */
trait InterpolatesInput
{
    protected function interpolate(string $template, array $input): string
    {
        $template = str_replace('{{input}}', $this->renderInput($input), $template);

        return preg_replace_callback('/\{\{\s*([A-Za-z0-9_.\-]+)\s*\}\}/', function (array $matches) use ($input) {
            $value = data_get($input, $matches[1]);

            if (is_array($value) || is_object($value)) {
                $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

                return $json === false ? '' : $json;
            }

            if (is_bool($value)) {
                return $value ? 'true' : 'false';
            }

            return $value === null ? '' : (string) $value;
        }, $template);
    }

    /**
     * What `{{input}}` stands for.
     *
     * A manual run and a webhook both carry their text under `text`, and a
     * prompt that receives `{"text":"…"}` verbatim asks the model to read a
     * wrapper nobody wanted. But the dispatcher merges every finished step's
     * `data` into that same bag, so as soon as one step has produced something
     * `text` is only a leftover of the run's input — and the structure is what
     * the next step is actually about. The text therefore wins only when it is
     * the whole payload; everything else keeps the JSON form.
     */
    private function renderInput(array $input): string
    {
        $text = $input['text'] ?? null;

        if (count($input) === 1 && (is_string($text) || is_int($text) || is_float($text))) {
            return (string) $text;
        }

        $encoded = json_encode($input, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return $encoded === false ? '{}' : $encoded;
    }
}
