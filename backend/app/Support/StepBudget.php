<?php

namespace App\Support;

/**
 * How long a single step may ask a worker to spend on it.
 *
 * `docker-compose.yml` gives the worker 600 s (`--timeout=600`) and the queue's
 * `retry_after` is 660. A step configured above that budget is not slow, it is
 * impossible: the process is killed mid-step and the run ends with a signal
 * message that names neither the field nor the budget. This class is the single
 * place that knows the limit, so the API, the importer, `workless:validate` and
 * the runners all answer with the same sentence.
 */
final class StepBudget
{
    /** The budget in seconds, from `config('workless.step_budget_seconds')`. */
    public static function limit(): int
    {
        return max(1, (int) config('workless.step_budget_seconds', 540));
    }

    /**
     * The config fields that can consume the worker's budget, per step type.
     *
     * @return list<string>
     */
    public static function fields(string $stepType): array
    {
        return match ($stepType) {
            'delay' => ['delay_seconds'],
            'http_request' => ['timeout'],
            'agent' => ['timeout'],
            default => [],
        };
    }

    /**
     * The first field asking more than the budget, as a sentence, or null.
     *
     * A non-numeric value is not this class's business: the runner falls back to
     * its own default, so there is nothing to refuse.
     */
    public static function violation(string $stepType, array $config): ?string
    {
        $limit = self::limit();

        foreach (self::fields($stepType) as $field) {
            $raw = $config[$field] ?? null;

            if (! is_numeric($raw)) {
                continue;
            }

            $seconds = (int) $raw;

            if ($seconds <= $limit) {
                continue;
            }

            return sprintf(
                '%s.%s asks for %d s; a worker gives a step at most %d s (WORKLESS_STEP_BUDGET). '
                .'Beyond that the queue kills the run mid-step with a signal message that names neither.',
                $stepType,
                $field,
                $seconds,
                $limit,
            );
        }

        return null;
    }
}
