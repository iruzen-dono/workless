<?php

namespace App\Services\StepRunner;

use App\Services\Mail\ImapMailbox;
use App\Support\StepBudget;
use Throwable;

/**
 * Reading the mailbox: a page of messages, headers and an excerpt.
 *
 * The body is not read here on purpose — a list of fifty mails must not drag
 * fifty bodies through the queue. `mail_fetch` is the step that opens one.
 */
class MailListRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    public function __construct(private ?ImapMailbox $mailbox = null)
    {
        $this->mailbox ??= new ImapMailbox;
    }

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written,
        // and the timeout may come from the workspace's imap integration rather
        // than the step, so the controller never saw it.
        if ($over = StepBudget::violation('mail_list', $config)) {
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

        $options = [
            'folder' => $this->interpolate((string) ($config['folder'] ?? 'INBOX'), $input),
            'limit' => (int) ($config['limit'] ?? ImapMailbox::DEFAULT_LIMIT),
            'page' => (int) ($config['page'] ?? 1),
            'unseen' => filter_var($config['unseen'] ?? false, FILTER_VALIDATE_BOOL),
            'from' => $this->interpolate((string) ($config['from'] ?? ''), $input),
            'subject' => $this->interpolate((string) ($config['subject'] ?? ''), $input),
            'since' => $this->interpolate((string) ($config['since'] ?? ''), $input),
            'mark_seen' => filter_var($config['mark_seen'] ?? false, FILTER_VALIDATE_BOOL),
            // On by default: an excerpt is what makes a list readable. Turned
            // off, the step downloads headers only.
            'excerpt' => filter_var($config['excerpt'] ?? true, FILTER_VALIDATE_BOOL),
        ];

        try {
            $result = $this->mailbox->list($config, $options);

            return [
                'success' => true,
                'messages' => $result['messages'],
                'count' => $result['count'],
                'page' => $result['page'],
                'limit' => $result['limit'],
            ];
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
            ['key' => 'folder', 'label' => 'Dossier', 'default' => 'INBOX', 'placeholder' => 'INBOX'],
            ['key' => 'limit', 'label' => 'Messages par page', 'type' => 'number', 'default' => 10],
            ['key' => 'page', 'label' => 'Page', 'type' => 'number', 'default' => 1],
            ['key' => 'unseen', 'label' => 'Non lus seulement', 'type' => 'select', 'options' => [
                ['value' => 'false', 'label' => 'Non'],
                ['value' => 'true', 'label' => 'Oui'],
            ]],
            ['key' => 'from', 'label' => 'Expéditeur contient'],
            ['key' => 'subject', 'label' => 'Sujet contient'],
            ['key' => 'since', 'label' => 'Depuis', 'placeholder' => '2026-12-01 ou 7 days ago'],
            ['key' => 'excerpt', 'label' => 'Inclure un extrait', 'type' => 'select', 'options' => [
                ['value' => 'true', 'label' => 'Oui'],
                ['value' => 'false', 'label' => 'Non'],
            ], 'help' => 'Sans extrait, la liste ne lit que les en-têtes.'],
            ['key' => 'mark_seen', 'label' => 'Marquer comme lu', 'type' => 'select', 'options' => [
                ['value' => 'false', 'label' => 'Non'],
                ['value' => 'true', 'label' => 'Oui'],
            ], 'help' => 'Par défaut la lecture ne change rien dans la boîte.'],
        ];
    }
}
