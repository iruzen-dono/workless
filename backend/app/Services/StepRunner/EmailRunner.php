<?php

namespace App\Services\StepRunner;

use Illuminate\Mail\Mailer;
use Illuminate\Support\Facades\Mail;

class EmailRunner implements DescribesConfig, HasOutboundEffect, StepRunnerInterface
{
    use InterpolatesInput;

    public function run(array $input, array $config): array
    {
        $to = trim($this->interpolate((string) ($config['to'] ?? ''), $input));
        $subject = $this->interpolate((string) ($config['subject'] ?? 'No Subject'), $input);
        $body = $this->interpolate((string) ($config['body'] ?? ''), $input);
        $attach = trim($this->interpolate((string) ($config['attach'] ?? ''), $input));

        // An attachment is a file the engine produced (an image, an export), not
        // a path a member may type: `/etc/hostname` is readable by the worker and
        // attaching it would send it out.
        if ($attach !== '') {
            [$resolved, $refusal] = $this->confineAttachment($attach);

            if ($refusal !== null) {
                return ['success' => false, 'error' => $refusal];
            }

            $attach = (string) $resolved;
        }

        if ($attach !== '' && ! is_file($attach)) {
            return [
                'success' => false,
                'error' => "Attachment not found: '{$attach}'.",
            ];
        }

        if ($to === '') {
            return [
                'success' => false,
                'error' => 'Recipient email (to) is required.',
            ];
        }

        if (! filter_var($to, FILTER_VALIDATE_EMAIL)) {
            return [
                'success' => false,
                'error' => "Invalid recipient email address: '{$to}'.",
            ];
        }

        // The SMTP host is a member's field too: an internal address turns the
        // step into a probe of the worker's own network.
        $smtpHost = trim((string) ($config['host'] ?? ''));

        if ($smtpHost !== '' && ($refusal = HttpTargetGuard::hostRefusal($smtpHost, 'host'))) {
            return ['success' => false, 'error' => $refusal];
        }

        try {
            $compose = function ($message) use ($to, $subject, $config, $attach) {
                $message->to($to)->subject($subject);

                if (! empty($config['from_address'])) {
                    $message->from(
                        (string) $config['from_address'],
                        (string) ($config['from_name'] ?? '')
                    );
                }

                if ($attach !== '') {
                    $message->attach($attach);
                }
            };

            // An `smtp` integration (host/port/username/password) becomes a
            // dedicated mailer, so the workspace's own server is used without
            // touching the application's default mail configuration. Without
            // one, the application mailer is used exactly as before.
            $mailer = $this->integrationMailer($config);

            if ($mailer === null) {
                Mail::raw($body, $compose);
            } else {
                $mailer->raw($body, $compose);
            }

            return [
                'success' => true,
                'to' => $to,
                'subject' => $subject,
                'body' => $body,
                'attached' => $attach !== '' ? $attach : null,
            ];
        } catch (\Throwable $e) {
            return [
                'success' => false,
                'error' => $e->getMessage(),
            ];
        }
    }

    /**
     * An attachment has to be a file the engine produced. Everything the worker
     * can read — `/proc/self/environ`, the logs, another workspace's images — is
     * one `is_file()` away otherwise, and the recipient is a member's field.
     *
     * @return array{0: ?string, 1: ?string} the resolved path, or the refusal
     */
    private function confineAttachment(string $attach): array
    {
        $root = realpath(storage_path('app'));

        if ($root === false) {
            return [null, 'The storage directory is missing; an attachment cannot be resolved.'];
        }

        $real = realpath($attach);

        if ($real === false) {
            return [null, "Attachment not found: '{$attach}'."];
        }

        if ($real !== $root && ! str_starts_with($real, $root.DIRECTORY_SEPARATOR)) {
            return [null, "Attachment '{$attach}' is outside the engine's storage ({$root}). A step only attaches files it produced."];
        }

        return [$real, null];
    }

    /**
     * @param  array<string, mixed>  $config
     */
    private function integrationMailer(array $config): ?Mailer
    {
        $host = trim((string) ($config['host'] ?? ''));

        if ($host === '') {
            return null;
        }

        // `encryption` is optional in an integration payload, and reading it
        // straight into the mailer above turned a missing key into an
        // ErrorException: the mailer was never built and the run failed before
        // the SMTP attempt could even happen.
        $encryption = $config['encryption'] ?? 'tls';

        // Laravel's MailManager caches a mailer per name, and every workspace
        // builds the same name, `integration`. A queue worker is one process
        // for all of them: the second run reused the first one's mailer, host
        // and credentials included. Drop the resolved mailers before building
        // this run's.
        Mail::forgetMailers();

        config(['mail.mailers.integration' => [
            'transport' => 'smtp',
            'host' => $host,
            'port' => (int) ($config['port'] ?? 587),
            'username' => $config['username'] ?? null,
            'password' => $config['password'] ?? null,
            'encryption' => in_array($encryption, ['tls', 'ssl'], true) ? $encryption : null,
        ]]);

        return Mail::mailer('integration');
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            [
                'key' => 'to',
                'label' => 'To',
                'type' => 'text',
                'required' => true,
                'placeholder' => 'vous@exemple.com',
                'help' => 'One address. It may come from the input, for example \'{{email}}\'.',
            ],
            ['key' => 'subject', 'label' => 'Subject', 'type' => 'text', 'default' => 'Workless — exécution'],
            [
                'key' => 'body',
                'label' => 'Body',
                'type' => 'textarea',
                'placeholder' => '{{response}}',
                'help' => 'Plain text; {{path.to.value}} inserts a value produced upstream.',
            ],
            [
                'key' => 'attach',
                'label' => 'Attachment',
                'type' => 'text',
                'placeholder' => '{{absolute_path}}',
                'help' => 'An absolute path produced by an earlier step (the image step returns `absolute_path`). Leave empty to send no attachment.',
            ],
            [
                'key' => 'from_address',
                'label' => 'From address',
                'type' => 'text',
                'help' => 'Optional. Without it the application mailer\'s own from address is used.',
            ],
            ['key' => 'from_name', 'label' => 'From name', 'type' => 'text'],
            [
                'key' => 'host',
                'label' => 'SMTP host',
                'type' => 'text',
                'placeholder' => 'smtp.exemple.com',
                'help' => 'Fill the six SMTP fields below to send through your own server. Leave empty to use the application mailer (MAIL_* in the backend environment).',
            ],
            ['key' => 'port', 'label' => 'SMTP port', 'type' => 'number', 'default' => 587],
            ['key' => 'username', 'label' => 'SMTP username', 'type' => 'text'],
            ['key' => 'password', 'label' => 'SMTP password', 'type' => 'password'],
            [
                'key' => 'encryption',
                'label' => 'Encryption',
                'type' => 'select',
                'default' => 'tls',
                'options' => [
                    ['value' => 'tls', 'label' => 'TLS (587)'],
                    ['value' => 'ssl', 'label' => 'SSL (465)'],
                    ['value' => 'none', 'label' => 'None (local relay)'],
                ],
            ],
        ];
    }

    /**
     * This step leaves the machine: the effect ledger must not let a replay
     * send it a second time.
     */
    public function effectKind(): string
    {
        return 'email';
    }
}
