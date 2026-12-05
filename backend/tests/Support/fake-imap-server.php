<?php

/**
 * A fake IMAP4rev1 server, enough of the protocol for the two mail steps.
 *
 * No real mailbox is ever touched: the test starts this process, gives it a
 * fixture, and the runner talks to it over a real socket — which is the only
 * honest way to prove that a filter becomes an IMAP criterion and that a list
 * never downloads a body.
 *
 * Usage: php fake-imap-server.php <fixture.json> <log file> <port file>
 */
$fixturePath = $argv[1] ?? null;
$logPath = $argv[2] ?? null;
$portPath = $argv[3] ?? null;

$messages = json_decode((string) @file_get_contents((string) $fixturePath), true);

if (! is_array($messages)) {
    fwrite(STDERR, "fixture unreadable\n");
    exit(1);
}

$server = stream_socket_server('tcp://127.0.0.1:0', $errno, $errstr);

if (! $server) {
    fwrite(STDERR, "bind failed: {$errstr}\n");
    exit(1);
}

$name = stream_socket_get_name($server, false);
$port = (int) substr((string) $name, strrpos((string) $name, ':') + 1);
file_put_contents((string) $portPath, (string) $port);

$connection = @stream_socket_accept($server, 25);

if (! $connection) {
    exit(2);
}

$log = static function (string $line) use ($logPath): void {
    if ($logPath) {
        file_put_contents($logPath, $line."\n", FILE_APPEND);
    }
};

$log('S: * OK [CAPABILITY IMAP4rev1] fake ready');
fwrite($connection, "* OK [CAPABILITY IMAP4rev1] fake ready\r\n");

$headers = static function (array $message): string {
    $lines = [
        'From: '.($message['from_name'] ?? '').' <'.$message['from_address'].'>',
        'To: '.($message['to'] ?? 'me@example.org'),
        'Subject: '.$message['subject'],
        'Date: '.$message['date'],
        'Message-ID: <msg'.$message['uid'].'@example.org>',
        'MIME-Version: 1.0',
    ];

    if (! empty($message['attachments'])) {
        $lines[] = 'Content-Type: multipart/mixed; boundary="limit-'.$message['uid'].'"';
    } else {
        $lines[] = 'Content-Type: text/plain; charset=UTF-8';
    }

    return implode("\r\n", $lines)."\r\n\r\n";
};

$body = static function (array $message): string {
    if (empty($message['attachments'])) {
        return (string) $message['text'];
    }

    $text = '--limit-'.$message['uid']."\r\n"
        ."Content-Type: text/plain; charset=UTF-8\r\n\r\n"
        .$message['text']."\r\n";

    foreach ($message['attachments'] as $attachment) {
        $text .= '--limit-'.$message['uid']."\r\n"
            .'Content-Type: '.$attachment['type'].'; name="'.$attachment['name']."\"\r\n"
            .'Content-Disposition: attachment; filename="'.$attachment['name']."\"\r\n"
            ."Content-Transfer-Encoding: base64\r\n\r\n"
            .base64_encode(str_repeat('x', (int) ($attachment['size'] ?? 10)))."\r\n";
    }

    return $text.'--limit-'.$message['uid']."--\r\n";
};

/**
 * BODYSTRUCTURE: one text part, or a mixed multipart whose second part carries
 * a filename — which is how the client decides that something is an attachment.
 */
$structure = static function (array $message): string {
    $text = '("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" '
        .strlen((string) $message['text']).' '.max(1, substr_count((string) $message['text'], "\n") + 1)
        .' NIL NIL NIL NIL)';

    if (empty($message['attachments'])) {
        return $text;
    }

    $parts = [$text];

    foreach ($message['attachments'] as $attachment) {
        [$major, $sub] = array_pad(explode('/', (string) $attachment['type'], 2), 2, 'OCTET-STREAM');
        $size = (int) ceil(((int) ($attachment['size'] ?? 10)) * 4 / 3);

        $parts[] = '("'.strtoupper($major).'" "'.strtoupper($sub).'" ("NAME" "'.$attachment['name'].'") '
            .'NIL NIL "BASE64" '.$size.' NIL ("ATTACHMENT" ("FILENAME" "'.$attachment['name'].'")) NIL NIL)';
    }

    return '('.implode('', $parts).' "MIXED" ("BOUNDARY" "limit-'.$message['uid'].'") NIL NIL NIL)';
};

$byUid = static function (int $uid) use ($messages): ?array {
    foreach ($messages as $message) {
        if ((int) $message['uid'] === $uid) {
            return $message;
        }
    }

    return null;
};

/** $set is "1,2,3", "1:3" or "*". */
$uidsIn = static function (string $set) use ($messages): array {
    if ($set === '*') {
        return array_map(static fn (array $m): int => (int) $m['uid'], $messages);
    }

    $uids = [];

    foreach (explode(',', $set) as $chunk) {
        if (str_contains($chunk, ':')) {
            [$from, $to] = array_map('intval', explode(':', $chunk));

            foreach (range(min($from, $to), max($from, $to)) as $uid) {
                $uids[] = $uid;
            }
        } elseif ($chunk !== '') {
            $uids[] = (int) $chunk;
        }
    }

    return $uids;
};

/** The subset of SEARCH criteria the steps can produce. */
$search = static function (string $criteria) use ($messages): array {
    $matched = $messages;
    $keep = static function (array $subset) use (&$matched): void {
        $ids = array_map(static fn (array $m): int => (int) $m['uid'], $subset);
        $matched = array_values(array_filter($matched, static fn (array $m): bool => in_array((int) $m['uid'], $ids, true)));
    };

    if (preg_match('/\bUID ([0-9,:*]+)/i', $criteria, $m)) {
        $keep(array_filter($matched, static function (array $row) use ($m): bool {
            foreach (explode(',', $m[1]) as $uid) {
                if ((string) $row['uid'] === trim($uid)) {
                    return true;
                }
            }

            return false;
        }));
    }

    if (preg_match('/UNSEEN/i', $criteria)) {
        $keep(array_filter($matched, static fn (array $m): bool => empty($m['seen'])));
    }

    if (preg_match('/FROM "([^"]*)"/i', $criteria, $m)) {
        $needle = strtolower($m[1]);
        $keep(array_filter($matched, static fn (array $row): bool => str_contains(strtolower((string) $row['from_address']), $needle)
            || str_contains(strtolower((string) ($row['from_name'] ?? '')), $needle)));
    }

    if (preg_match('/SUBJECT "([^"]*)"/i', $criteria, $m)) {
        $needle = strtolower($m[1]);
        $keep(array_filter($matched, static fn (array $row): bool => str_contains(strtolower((string) $row['subject']), $needle)));
    }

    if (preg_match('/SINCE (\d{1,2}-[A-Za-z]{3}-\d{4})/i', $criteria, $m)) {
        $since = strtotime($m[1]);
        $keep(array_filter($matched, static fn (array $row): bool => strtotime((string) $row['date']) >= $since));
    }

    return array_map(static fn (array $m): int => (int) $m['uid'], $matched);
};

while (($line = fgets($connection)) !== false) {
    $raw = rtrim($line, "\r\n");
    $log('C: '.$raw);

    if (trim($raw) === '') {
        continue;
    }

    $parts = preg_split('/\s+/', trim($raw));
    $tag = array_shift($parts);
    $command = strtoupper(array_shift($parts) ?? '');

    if ($command === 'UID') {
        $command = strtoupper(array_shift($parts) ?? '');
    }

    $reply = static function (string $text) use ($connection, $log): void {
        $log('S: '.$text);
        fwrite($connection, $text."\r\n");
    };

    switch ($command) {
        case 'CAPABILITY':
            $reply('* CAPABILITY IMAP4rev1');
            $reply($tag.' OK CAPABILITY completed');
            break;

        case 'LOGIN':
        case 'NOOP':
        case 'STORE':
            $reply($tag.' OK '.$command.' completed');
            break;

        case 'LIST':
            $reply('* LIST () "/" "INBOX"');
            $reply($tag.' OK LIST completed');
            break;

        case 'SELECT':
        case 'EXAMINE':
            $reply('* '.count($messages).' EXISTS');
            $reply('* 0 RECENT');
            $reply('* FLAGS (\Seen \Answered \Flagged \Deleted \Draft)');
            $reply('* OK [UIDVALIDITY 1] UIDs valid');
            $reply('* OK [UIDNEXT '.(count($messages) + 1).'] Predicted next UID');
            $reply($tag.' OK [READ-WRITE] '.$command.' completed');
            break;

        case 'SEARCH':
            $reply('* SEARCH '.implode(' ', $search(implode(' ', $parts))));
            $reply($tag.' OK SEARCH completed');
            break;

        case 'FETCH':
            $set = array_shift($parts) ?? '*';
            $requested = strtoupper(implode(' ', $parts));

            foreach ($uidsIn($set) as $uid) {
                $message = $byUid($uid);

                if ($message === null) {
                    continue;
                }

                $pieces = ['UID '.$uid, 'FLAGS ('.(empty($message['seen']) ? '' : '\\Seen').')'];

                if (str_contains($requested, 'INTERNALDATE')) {
                    $pieces[] = 'INTERNALDATE "'.date('d-M-Y H:i:s O', strtotime((string) $message['date'])).'"';
                }

                if (str_contains($requested, 'RFC822.SIZE')) {
                    $pieces[] = 'RFC822.SIZE '.strlen($body($message));
                }

                if (str_contains($requested, 'RFC822.HEADER')) {
                    $raw = $headers($message);
                    $pieces[] = 'RFC822.HEADER {'.strlen($raw)."}\r\n".$raw;
                }

                if (str_contains($requested, 'RFC822.TEXT')) {
                    $raw = $body($message);
                    $pieces[] = 'RFC822.TEXT {'.strlen($raw)."}\r\n".$raw;
                }

                if (str_contains($requested, 'BODYSTRUCTURE')) {
                    $pieces[] = 'BODYSTRUCTURE '.$structure($message);
                }

                $reply('* '.$uid.' FETCH ('.implode(' ', $pieces).')');
            }

            $reply($tag.' OK FETCH completed');
            break;

        case 'LOGOUT':
            $reply('* BYE logging out');
            $reply($tag.' OK LOGOUT completed');
            break 2;

        default:
            $reply($tag.' OK '.$command.' completed');
    }
}

fclose($connection);
fclose($server);
