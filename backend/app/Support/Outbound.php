<?php

namespace App\Support;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * A HTTP client for an address this instance does not control.
 *
 * `HttpTargetGuard` judges the address that was *written down*. A redirect is
 * judged by nobody and lands wherever the far end says — a `302` to
 * `http://169.254.169.254/latest/meta-data/` is exactly the request forgery the
 * guard exists to stop, and Guzzle follows redirects by default.
 *
 * `http_request` already refuses to follow them (`allow_redirects => false`).
 * Every step that dials a member-supplied `base_url`, and every notification
 * webhook, has to do the same: the address was checked once, not twice.
 */
final class Outbound
{
    public static function client(int $timeout = 10): PendingRequest
    {
        return Http::timeout($timeout)->withOptions(['allow_redirects' => false]);
    }
}
