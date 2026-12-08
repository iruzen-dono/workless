<?php

namespace Tests\Fixtures;

use App\Services\StepRunner\DescribesConfig;
use App\Services\StepRunner\HasOutboundEffect;
use App\Services\StepRunner\StepRunnerInterface;

/**
 * Stands in for a runner that sends something — a mail, a message, a payment.
 *
 * It counts its calls, so a test can tell whether the effect ledger let a
 * replay run it again; and it can refuse once, to prove the ledger keys on a
 * success and not on an attempt.
 */
class SendingRunner implements DescribesConfig, HasOutboundEffect, StepRunnerInterface
{
    public static int $calls = 0;

    public static bool $refuse = false;

    public static function reset(): void
    {
        self::$calls = 0;
        self::$refuse = false;
    }

    public function describe(): array
    {
        return [];
    }

    public function effectKind(): string
    {
        return 'fixture_send';
    }

    public function run(array $input, array $config): array
    {
        self::$calls++;

        if (self::$refuse) {
            return ['success' => false, 'error' => 'The provider said no.'];
        }

        return ['success' => true, 'sent' => self::$calls];
    }
}
