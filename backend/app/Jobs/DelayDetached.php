<?php

namespace App\Jobs;

use RuntimeException;

/**
 * The run reached a delay it refuses to sleep through.
 *
 * A `delay` above `workless.delay_inline_seconds` is not waited on inside the
 * worker: the step is parked as `pending` with its wake time, the resume cursor
 * points at it, and a **new** dispatcher job is queued with that delay — the
 * worker is free for anything else in the meantime.
 *
 * Thrown from `executeStep()` and caught in `handle()`, which performs the
 * handoff. It is not an error: the execution stays `running`.
 */
class DelayDetached extends RuntimeException
{
    public function __construct(public int $seconds, string $message = '')
    {
        parent::__construct($message !== '' ? $message : "Detached for a {$seconds}s delay.");
    }
}
