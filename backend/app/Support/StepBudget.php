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
     * `delay` is deliberately absent: it no longer sleeps in the worker past
     * `workless.delay_inline_seconds` — the dispatcher parks the run and queues
     * a new job for the wake time, so a step asking for an hour costs a row and
     * a delayed job, not an hour of a worker. Its only bound is a sanity
     * maximum, checked by `delayViolation()`.
     *
     * @return list<string>
     */
    public static function fields(string $stepType): array
    {
        return match ($stepType) {
            'http_request' => ['timeout'],
            'agent' => ['timeout'],
            // Added in 0.5.0 without the rule the other two obey: an image
            // generation or a bridge call is as long as the server answers,
            // and the worker kills the process mid-step just the same.
            'image' => ['timeout'],
            'whatsapp_message' => ['timeout'],
            // The mail steps arrived after the rule was written and inherited the
            // same shape: `timeout` reaches the socket without a ceiling, so a
            // stored step could hold a worker past the point the queue kills it.
            'mail_list' => ['timeout'],
            'mail_fetch' => ['timeout'],
            // Each of these reads `config['timeout']` and hands it to
            // `Http::timeout()`, so the worker can be killed inside the call
            // just as it can inside an `http_request`.
            'ai' => ['timeout'],
            'telegram_message' => ['timeout'],
            'discord_message' => ['timeout'],
            'slack_message' => ['timeout'],
            default => [],
        };
    }

    /** How long a delay may be slept inside the worker before the run is parked. */
    public static function inlineLimit(): int
    {
        return max(0, (int) config('workless.delay_inline_seconds', 30));
    }

    /**
     * The first field asking more than the budget, as a sentence, or null.
     *
     * A non-numeric value is not this class's business: the runner falls back to
     * its own default, so there is nothing to refuse.
     */
    public static function violation(string $stepType, array $config): ?string
    {
        if ($stepType === 'delay') {
            return self::delayViolation($config);
        }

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

    /**
     * A delay may be long — that is the point of parking the run — but not
     * absurd: ten years is a typo, and a typo should not sit in a queue for a
     * decade.
     */
    public static function delayViolation(array $config): ?string
    {
        $max = max(1, (int) config('workless.delay_max_seconds', 2_592_000));
        $raw = $config['delay_seconds'] ?? null;

        if (! is_numeric($raw)) {
            return null;
        }

        $seconds = (int) $raw;

        if ($seconds <= $max) {
            return null;
        }

        return sprintf(
            'delay.delay_seconds asks for %d s; the maximum is %d s (WORKLESS_DELAY_MAX). '
            .'A long wait is allowed — it is parked, not slept — but this looks like a typo.',
            $seconds,
            $max,
        );
    }
}
