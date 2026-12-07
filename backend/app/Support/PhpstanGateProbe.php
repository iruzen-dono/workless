<?php

namespace App\Support;

/**
 * Temporary: proves the `analyse (PHP)` job turns red on a new error.
 */
final class PhpstanGateProbe
{
    public static function answer(): int
    {
        return 'not an int';
    }
}
