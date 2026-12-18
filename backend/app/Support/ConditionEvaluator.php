<?php

namespace App\Support;

/**
 * One place that answers "does this condition hold?".
 *
 * Three callers used to answer it three ways: the `condition` step runner, the
 * `loop` exit test, and `DispatcherJob::evaluateCondition()` on a connection's
 * `condition_expression` — where an operator the match did not know fell
 * through to `==` in silence (`600 >= 500` was false, `contains` was false).
 * They now share this match, and an operator nobody implements is false, never
 * a guess.
 */
final class ConditionEvaluator
{
    public static function matches(mixed $actual, mixed $operator, mixed $expected): bool
    {
        $operator = is_string($operator) ? $operator : 'equals';

        return match ($operator) {
            'equals', '==' => $actual == $expected,
            'not_equals', '!=' => $actual != $expected,
            'gt', '>' => $actual > $expected,
            'gte', '>=' => $actual >= $expected,
            'lt', '<' => $actual < $expected,
            'lte', '<=' => $actual <= $expected,
            'contains' => is_string($actual) && str_contains($actual, (string) $expected),
            'not_contains' => is_string($actual) && ! str_contains($actual, (string) $expected),
            'starts_with' => is_string($actual) && str_starts_with($actual, (string) $expected),
            'ends_with' => is_string($actual) && str_ends_with($actual, (string) $expected),
            'is_empty' => empty($actual),
            'is_not_empty' => ! empty($actual),
            'in_array' => is_array($expected) && in_array($actual, $expected, true),
            'not_in_array' => is_array($expected) && ! in_array($actual, $expected, true),
            'true' => $actual === true || $actual === 'true' || $actual === 1,
            'false' => $actual === false || $actual === 'false' || $actual === 0,
            default => false,
        };
    }

    /**
     * The operators a select should offer: everything matches() reads except the
     * in_array pair — their expected value has to be an array and the field of a
     * condition, loop or connection is text.
     *
     * @return list<array{value: string, label: string}>
     */
    public static function options(): array
    {
        return array_map(
            static fn (string $operator): array => ['value' => $operator, 'label' => $operator],
            ['==', '!=', '>', '>=', '<', '<=', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty'],
        );
    }
}
