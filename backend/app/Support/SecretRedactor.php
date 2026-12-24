<?php

namespace App\Support;

/**
 * Masks the credentials a workflow definition can carry before it leaves in an
 * audit document (issue #224).
 *
 * A step writes its own credentials in its config — `api_key` on the ai step,
 * `bot_token` on Telegram, `webhook_url` on Discord/Slack, an `Authorization`
 * header on http_request. The audit pack embeds the pinned definition whole,
 * and the signed share link serves that document to someone without an
 * account: the credential travelled with the link. The definition stays in
 * place — a reader wants to know what the run held — only the values of the
 * secret-bearing keys are replaced.
 */
final class SecretRedactor
{
    /** The word the masked value is replaced with. */
    public const MASK = '[redacted]';

    /**
     * Key names (lowercased) whose value is a credential, whatever its shape.
     * `headers` goes whole: an Authorization bearer hides inside an arbitrary
     * header name.
     */
    private const KEYS = [
        'api_key',
        'apikey',
        'token',
        'bot_token',
        'access_token',
        'auth_token',
        'refresh_token',
        'password',
        'secret',
        'client_secret',
        'webhook_url',
        'authorization',
        'headers',
    ];

    /** Suffixes that make any key a credential (`telegram_bot_token`, `smtp_password`). */
    private const SUFFIXES = ['_token', '_secret', '_password', '_api_key', 'api_key', 'webhook_url'];

    /** A step config, with every credential value replaced by the mask. */
    public static function config(mixed $config): mixed
    {
        if (! is_array($config)) {
            return $config;
        }

        foreach ($config as $key => $value) {
            if (is_string($key) && self::isSecret($key)) {
                $config[$key] = self::MASK;

                continue;
            }

            if (is_array($value)) {
                $config[$key] = self::config($value);
            }
        }

        return $config;
    }

    /**
     * The pinned definition: `steps[].config` is the only place a credential
     * can sit, the rest is graph and labels.
     *
     * @param  array<string, mixed>|null  $definition
     * @return array<string, mixed>|null
     */
    public static function definition(?array $definition): ?array
    {
        if ($definition === null) {
            return null;
        }

        foreach ($definition['steps'] ?? [] as $index => $step) {
            if (is_array($step) && array_key_exists('config', $step)) {
                $definition['steps'][$index]['config'] = self::config($step['config']);
            }
        }

        return $definition;
    }

    /**
     * Rows that embed the Step model whole — step results and execution logs
     * both serialise `step.config` along with the row.
     *
     * @param  array<int, mixed>  $rows
     * @return array<int, mixed>
     */
    public static function stepRows(array $rows): array
    {
        foreach ($rows as $index => $row) {
            if (is_array($row) && isset($row['step']) && is_array($row['step']) && array_key_exists('config', $row['step'])) {
                $rows[$index]['step']['config'] = self::config($row['step']['config']);
            }
        }

        return $rows;
    }

    private static function isSecret(string $key): bool
    {
        $key = strtolower($key);

        if (in_array($key, self::KEYS, true)) {
            return true;
        }

        foreach (self::SUFFIXES as $suffix) {
            if (str_ends_with($key, $suffix)) {
                return true;
            }
        }

        return false;
    }
}
