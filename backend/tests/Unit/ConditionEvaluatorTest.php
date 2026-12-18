<?php

namespace Tests\Unit;

use App\Support\ConditionEvaluator;
use PHPUnit\Framework\TestCase;

class ConditionEvaluatorTest extends TestCase
{
    public function test_the_six_comparisons(): void
    {
        $this->assertTrue(ConditionEvaluator::matches(500, '==', '500'));
        $this->assertFalse(ConditionEvaluator::matches(500, '!=', '500'));
        $this->assertTrue(ConditionEvaluator::matches(600, '>', '500'));
        $this->assertTrue(ConditionEvaluator::matches(600, '>=', '500'), 'the operator the loop select was hiding');
        $this->assertTrue(ConditionEvaluator::matches(500, '>=', '500'));
        $this->assertFalse(ConditionEvaluator::matches(400, '>=', '500'));
        $this->assertTrue(ConditionEvaluator::matches(400, '<', '500'));
        $this->assertTrue(ConditionEvaluator::matches(400, '<=', '500'));
        $this->assertFalse(ConditionEvaluator::matches(600, '<=', '500'));
    }

    public function test_the_long_names_are_aliases(): void
    {
        $this->assertTrue(ConditionEvaluator::matches('ok', 'equals', 'ok'));
        $this->assertTrue(ConditionEvaluator::matches('ok', 'not_equals', 'no'));
        $this->assertTrue(ConditionEvaluator::matches(2, 'gt', 1));
        $this->assertTrue(ConditionEvaluator::matches(2, 'gte', 2));
        $this->assertTrue(ConditionEvaluator::matches(1, 'lt', 2));
        $this->assertTrue(ConditionEvaluator::matches(2, 'lte', 2));
    }

    public function test_the_string_operators(): void
    {
        $this->assertTrue(ConditionEvaluator::matches('all ok here', 'contains', 'ok'));
        $this->assertFalse(ConditionEvaluator::matches('all ok here', 'not_contains', 'ok'));
        $this->assertTrue(ConditionEvaluator::matches('all ok here', 'starts_with', 'all'));
        $this->assertTrue(ConditionEvaluator::matches('all ok here', 'ends_with', 'here'));
        // Non-strings are simply not a match — never a TypeError.
        $this->assertFalse(ConditionEvaluator::matches(42, 'contains', '4'));
    }

    public function test_emptiness(): void
    {
        $this->assertTrue(ConditionEvaluator::matches('', 'is_empty', null));
        $this->assertTrue(ConditionEvaluator::matches(null, 'is_empty', null));
        $this->assertTrue(ConditionEvaluator::matches([], 'is_empty', null));
        $this->assertFalse(ConditionEvaluator::matches('x', 'is_empty', null));
        $this->assertTrue(ConditionEvaluator::matches('x', 'is_not_empty', null));
    }

    public function test_the_array_pair_and_the_booleans(): void
    {
        $this->assertTrue(ConditionEvaluator::matches('b', 'in_array', ['a', 'b']));
        $this->assertFalse(ConditionEvaluator::matches('c', 'in_array', ['a', 'b']));
        $this->assertTrue(ConditionEvaluator::matches('c', 'not_in_array', ['a', 'b']));
        // The expected value has to be an array; a string is not one.
        $this->assertFalse(ConditionEvaluator::matches('b', 'in_array', 'b'));

        $this->assertTrue(ConditionEvaluator::matches(true, 'true', null));
        $this->assertTrue(ConditionEvaluator::matches('true', 'true', null));
        $this->assertTrue(ConditionEvaluator::matches(0, 'false', null));
        $this->assertFalse(ConditionEvaluator::matches(1, 'false', null));
    }

    public function test_an_unknown_operator_is_false_never_a_guess(): void
    {
        $this->assertFalse(ConditionEvaluator::matches(600, 'approximately', '500'));
        $this->assertFalse(ConditionEvaluator::matches(500, '', '500'));

        // A missing operator is `equals`, as every caller defaulted to.
        $this->assertTrue(ConditionEvaluator::matches(500, null, '500'));
    }

    public function test_the_offered_options_are_the_operators_it_reads(): void
    {
        $values = array_column(ConditionEvaluator::options(), 'value');

        foreach (['==', '!=', '>', '>=', '<', '<=', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty'] as $operator) {
            $this->assertContains($operator, $values);
        }

        // The in_array pair stays out: the expected value would have to be an
        // array and the field of a condition, a loop or a connection is text.
        $this->assertNotContains('in_array', $values);
    }
}
