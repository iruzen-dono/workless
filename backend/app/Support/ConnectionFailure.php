<?php

namespace App\Support;

use Throwable;

/**
 * The part of a connection failure that is safe to show.
 *
 * The framework message reads "cURL error 28: Connection timed out after
 * 10000 milliseconds (see https://curl.se/libcurl/c/libcurl-errors.html) for
 * https://api.telegram.org/bot<token>/sendMessage". The tail after " for " is
 * the request URL, and for Telegram, Discord, Slack or a failure webhook that
 * URL *is* the credential. It went into the log line and into the step's
 * error, where every member of the workspace reads it.
 *
 * Keep the cURL line, drop the URL.
 */
final class ConnectionFailure
{
    public static function summary(Throwable $e): string
    {
        $message = $e->getMessage();

        // Guzzle appends " (see <libcurl docs>) for <the request url>".
        $see = strpos($message, ' (see ');
        if ($see !== false) {
            $message = substr($message, 0, $see);
        }

        // Whatever spelling the tail takes, no request URL survives.
        $message = preg_replace('#\s+for\s+https?://\S+.*$#s', '', $message) ?? $message;
        $message = preg_replace('#https?://\S+#', '[url]', $message) ?? $message;
        $message = trim($message);

        return $message !== '' ? $message : 'Connection failed.';
    }
}
