<?php

namespace App\Services\StepRunner;

use App\Services\Mail\ImapMailbox;
use App\Support\StepBudget;
use Throwable;

/**
 * One message, by uid: subject, addresses, text body, and the attachments as
 * metadata only (name, size, type). The attachment bytes stay on the server —
 * a run is stored and replayed, and a 20 MB PDF has no business in one.
 */
class MailFetchRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    public function __construct(private ?ImapMailbox $mailbox = null)
    {
        $this->mailbox ??= new ImapMailbox;
    }

    public function run(array $input, array $config): array
    {
        // Same rule as mail_list: the timeout can come from the integration,
        // where no write surface validates it.
        if ($over = StepBudget::violation('mail_fetch', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        if (! $this->mailbox->isConfigured($config)) {
            return [
                'success' => false,
                'error' => $this->mailbox->configurationMessage($config),
            ];
        }

        $raw = trim($this->interpolate((string) ($config['uid'] ?? ''), $input));

        if ($raw === '') {
            return [
                'success' => false,
                'error' => 'A uid is required: pass one from mail_list, or {{steps.<id>.messages.0.uid}}.',
            ];
        }

        if (! ctype_digit($raw)) {
            return [
                'success' => false,
                'error' => "The uid must be a number, got '{$raw}'.",
            ];
        }

        try {
            $message = $this->mailbox->fetch($config, (int) $raw, [
                'folder' => $this->interpolate((string) ($config['folder'] ?? 'INBOX'), $input),
                'mark_seen' => filter_var($config['mark_seen'] ?? false, FILTER_VALIDATE_BOOL),
            ]);

            return ['success' => true] + $message;
        } catch (Throwable $e) {
            return [
                'success' => false,
                'error' => $e->getMessage(),
            ];
        }
    }

    public function describe(): array
    {
        return [
            ['key' => 'uid', 'label' => 'UID du message', 'required' => true, 'placeholder' => '{{steps.mail_1.messages.0.uid}}'],
            ['key' => 'folder', 'label' => 'Dossier', 'default' => 'INBOX'],
            ['key' => 'mark_seen', 'label' => 'Marquer comme lu', 'type' => 'select', 'options' => [
                ['value' => 'false', 'label' => 'Non'],
                ['value' => 'true', 'label' => 'Oui'],
            ]],
        ];
    }
}
