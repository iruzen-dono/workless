<?php

namespace App\Services\Mail;

use Carbon\Carbon;
use Throwable;
use Webklex\PHPIMAP\Client;
use Webklex\PHPIMAP\ClientManager;
use Webklex\PHPIMAP\Folder;

/**
 * Reading a mailbox over IMAP, on top of the workspace's `imap` integration.
 *
 * The image ships with `pdo pdo_pgsql pcntl` only, so `ext-imap` is absent and
 * `webklex/php-imap` speaks the protocol over a socket instead: no image
 * change, no extension to compile, and the same app-password that sends mail
 * also reads it.
 *
 * Two rules hold here. A missing integration is refused with the words that fix
 * it, not with a stack trace — the same shape as the disabled `code` step. And
 * nothing reads a message body except `fetch`: a list of a hundred mails must
 * cost one header round-trip, not a hundred bodies.
 */
class ImapMailbox
{
    /** A list is a glance, not an export: beyond this it is a different feature. */
    public const MAX_LIMIT = 50;

    public const DEFAULT_LIMIT = 10;

    /** Characters of body kept in a list excerpt. */
    public const EXCERPT_LENGTH = 280;

    /** Ceiling on the body a single fetch may return, in characters. */
    public const MAX_BODY = 200_000;

    /**
     * What to say when nothing is connected. Names the fields, because the
     * person reading it is on the integrations page a click away.
     */
    public function missingIntegrationMessage(): string
    {
        return 'This workspace has no connected imap integration. Connect one in Integrations '
            .'(host, port, username, password, encryption) — the same app password that sends mail '
            .'reads it — or set host/port/username/password on the step itself.';
    }

    public function isConfigured(array $config): bool
    {
        return trim((string) ($config['host'] ?? '')) !== '';
    }

    /**
     * @param  array<string, mixed>  $config  host, port, username, password, encryption
     * @return array{uid: int, subject: string, from: array{name: string, address: string}, date: ?string, seen: bool, excerpt: string}
     */
    public function toSummary(object $message, bool $withExcerpt = true): array
    {
        $from = $message->getFrom()->first();

        return [
            'uid' => (int) $message->getUid(),
            'subject' => (string) ($message->subject ?? ''),
            'from' => [
                'name' => (string) ($from->personal ?? ''),
                'address' => (string) ($from->mail ?? ''),
            ],
            'date' => $this->isoDate($message->date ?? null),
            'seen' => $this->isSeen($message),
            // Reading the text part is the one expensive thing a list can do:
            // callers that only need headers turn it off.
            'excerpt' => $withExcerpt
                ? $this->excerpt($this->body($message, self::EXCERPT_LENGTH * 4))
                : '',
        ];
    }

    /**
     * One message, by uid: the text body and the attachments as metadata. The
     * attachment content never enters the run — a run is stored, replayed and
     * read by an agent, and a 20 MB PDF does not belong in any of those.
     *
     * @return array<string, mixed>
     */
    public function toDetail(object $message): array
    {
        $body = $this->body($message, self::MAX_BODY);
        $truncated = mb_strlen($body) >= self::MAX_BODY;

        return $this->toSummary($message) + [
            'to' => $this->addressList($message->getTo()),
            'message_id' => (string) ($message->message_id ?? ''),
            'text' => $body,
            'truncated' => $truncated,
            'attachments' => $this->attachments($message),
        ];
    }

    /**
     * @return list<array{name: string, size: int, type: string}>
     */
    public function attachments(object $message): array
    {
        $list = [];

        try {
            foreach ($message->getAttachments() as $attachment) {
                $list[] = [
                    'name' => (string) ($attachment->name ?? ''),
                    'size' => (int) ($attachment->size ?? 0),
                    'type' => (string) ($attachment->content_type ?? ''),
                ];
            }
        } catch (Throwable) {
            // A body structure the server answers badly loses the list, not the
            // message: the text is what the step is for.
        }

        return $list;
    }

    /**
     * @param  array<string, mixed>  $config
     * @param  array<string, mixed>  $options  folder, limit, page, unseen, from, subject, since, mark_seen
     * @return array{messages: list<array<string, mixed>>, count: int, page: int, limit: int}
     */
    public function list(array $config, array $options): array
    {
        $limit = $this->limit($options['limit'] ?? self::DEFAULT_LIMIT);
        $page = max(1, (int) ($options['page'] ?? 1));

        $client = $this->connect($config);

        try {
            $folder = $this->folder($client, $options['folder'] ?? null);
            $withExcerpt = ! array_key_exists('excerpt', $options) || $options['excerpt'] !== false;

            $query = $folder->query()
                ->setFetchOrderDesc()
                ->setFetchBody($withExcerpt)
                ->limit($limit, $page);

            if (empty($options['mark_seen'])) {
                $query->leaveUnread();
            }

            if (! empty($options['unseen'])) {
                $query->whereUnseen();
            }

            if (($from = trim((string) ($options['from'] ?? ''))) !== '') {
                $query->whereFrom($from);
            }

            if (($subject = trim((string) ($options['subject'] ?? ''))) !== '') {
                $query->whereSubject($subject);
            }

            if (($since = $this->since($options['since'] ?? null)) !== null) {
                $query->whereSince($since);
            }

            $messages = [];

            foreach ($query->get() as $message) {
                $messages[] = $this->toSummary($message, $withExcerpt);
            }

            return [
                'messages' => $messages,
                'count' => count($messages),
                'page' => $page,
                'limit' => $limit,
            ];
        } finally {
            $client->disconnect();
        }
    }

    /**
     * @param  array<string, mixed>  $config
     * @param  array<string, mixed>  $options  folder, mark_seen
     * @return array<string, mixed>
     */
    public function fetch(array $config, int $uid, array $options): array
    {
        $client = $this->connect($config);

        try {
            $folder = $this->folder($client, $options['folder'] ?? null);
            $query = $folder->query()->whereUid($uid);

            if (empty($options['mark_seen'])) {
                $query->leaveUnread();
            }

            $message = $query->get()->first();

            if ($message === null) {
                throw new MailNotFoundException("No message with uid {$uid} in that folder.");
            }

            return $this->toDetail($message);
        } finally {
            $client->disconnect();
        }
    }

    /**
     * @param  array<string, mixed>  $config
     */
    public function connect(array $config): Client
    {
        if (! $this->isConfigured($config)) {
            throw new MailNotConfiguredException($this->missingIntegrationMessage());
        }

        $manager = app(ClientManager::class);

        $client = $manager->make([
            'host' => trim((string) $config['host']),
            'port' => (int) ($config['port'] ?? 993),
            'username' => (string) ($config['username'] ?? ''),
            'password' => (string) ($config['password'] ?? ''),
            // `none` is what the tests use against a local socket; the real
            // providers use ssl or starttls.
            'encryption' => $this->encryption($config['encryption'] ?? 'ssl'),
            'validate_cert' => (bool) ($config['validate_cert'] ?? true),
            'protocol' => 'imap',
            'timeout' => (int) ($config['timeout'] ?? 15),
        ]);

        return $client->connect();
    }

    public function folder(Client $client, ?string $name): Folder
    {
        $name = trim((string) ($name ?? '')) ?: 'INBOX';

        return $client->getFolder($name)
            ?? throw new MailNotFoundException("That mailbox has no folder named '{$name}'.");
    }

    private function encryption(mixed $value): string
    {
        $value = strtolower(trim((string) $value));

        return match ($value) {
            'tls', 'starttls' => 'tls',
            'none', 'plain', 'false' => 'none',
            default => 'ssl',
        };
    }

    private function limit(mixed $value): int
    {
        $limit = (int) ($value ?: self::DEFAULT_LIMIT);

        return max(1, min($limit, self::MAX_LIMIT));
    }

    private function since(mixed $value): ?Carbon
    {
        $value = trim((string) $value);

        if ($value === '') {
            return null;
        }

        try {
            return Carbon::parse($value);
        } catch (Throwable) {
            throw new MailConfigurationException(
                "Cannot read the date '{$value}'. Use an ISO date (2026-12-01) or a phrase like '7 days ago'."
            );
        }
    }

    private function body(object $message, int $cap): string
    {
        try {
            $text = (string) $message->getTextBody();
        } catch (Throwable) {
            return '';
        }

        return mb_substr($text, 0, $cap);
    }

    private function excerpt(string $text): string
    {
        $flat = trim(preg_replace('/\s+/u', ' ', $text) ?? '');

        return mb_strlen($flat) > self::EXCERPT_LENGTH
            ? mb_substr($flat, 0, self::EXCERPT_LENGTH).'…'
            : $flat;
    }

    private function isoDate(mixed $date): ?string
    {
        try {
            if ($date === null || (is_object($date) && method_exists($date, 'first') && $date->first() === null)) {
                return null;
            }

            $first = is_object($date) && method_exists($date, 'first') ? $date->first() : $date;

            return $first?->toDateTime()?->format(DATE_ATOM);
        } catch (Throwable) {
            return null;
        }
    }

    private function isSeen(object $message): bool
    {
        try {
            foreach ($message->getFlags() as $flag) {
                if (is_string($flag) && str_contains(strtolower($flag), 'seen')) {
                    return true;
                }
            }
        } catch (Throwable) {
            // A server that answers no flags leaves the message unread: the
            // safe default, since the step does not touch the mailbox.
        }

        return false;
    }

    /**
     * @return list<array{name: string, address: string}>
     */
    private function addressList(mixed $addresses): array
    {
        $list = [];

        // An Attribute is ArrayAccess, not an iterator: `foreach` over it walks
        // the object's own (protected) properties and yields nothing.
        $items = match (true) {
            is_object($addresses) && method_exists($addresses, 'all') => $addresses->all(),
            is_iterable($addresses) => $addresses,
            default => [],
        };

        foreach ($items as $address) {
            $list[] = [
                'name' => (string) ($address->personal ?? ''),
                'address' => (string) ($address->mail ?? ''),
            ];
        }

        return $list;
    }
}
