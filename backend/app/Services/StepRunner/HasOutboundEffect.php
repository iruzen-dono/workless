<?php

namespace App\Services\StepRunner;

/**
 * A runner whose step leaves the machine: it sends a mail, a message, a payment.
 *
 * Replaying a run must not send again what the source already sent, and the
 * engine cannot guess which steps those are — a `http_request` may be a read or
 * a write, so the runner says it instead. The dispatcher consults the ledger
 * for the types that implement this interface, records a claim after a
 * successful run, and skips the step when the claim already exists.
 */
interface HasOutboundEffect
{
    /**
     * A short word for the ledger and the run detail: `email`, `slack`, `http`.
     */
    public function effectKind(): string;
}
