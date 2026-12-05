<?php

namespace Tests\Support;

use RuntimeException;

/**
 * Starts fake-imap-server.php in its own process and hands the test a port.
 *
 * A real socket, a real protocol dialog, no real mailbox: the runner cannot
 * tell this apart from a provider, which is the point.
 */
class FakeImapServer
{
    /** @var resource|null */
    private $process = null;

    private string $directory;

    private string $logFile;

    private int $port;

    /**
     * @param  list<array<string, mixed>>  $messages
     */
    public static function start(array $messages): self
    {
        $server = new self($messages);

        return $server->boot();
    }

    private function __construct(array $messages)
    {
        $this->directory = sys_get_temp_dir().'/fake-imap-'.bin2hex(random_bytes(4));
        mkdir($this->directory, 0700, true);

        $this->logFile = $this->directory.'/dialogue.log';
        touch($this->logFile);

        file_put_contents($this->directory.'/fixture.json', json_encode($messages, JSON_THROW_ON_ERROR));
    }

    private function boot(): self
    {
        $portFile = $this->directory.'/port';

        $command = escapeshellarg(PHP_BINARY).' '
            .escapeshellarg(__DIR__.'/fake-imap-server.php').' '
            .escapeshellarg($this->directory.'/fixture.json').' '
            .escapeshellarg($this->logFile).' '
            .escapeshellarg($portFile);

        $this->process = proc_open($command, [
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ], $pipes);

        $deadline = microtime(true) + 10;

        while (microtime(true) < $deadline) {
            clearstatcache(true, $portFile);

            if (is_file($portFile) && ($port = (int) file_get_contents($portFile)) > 0) {
                $this->port = $port;

                return $this;
            }

            usleep(50_000);
        }

        throw new RuntimeException('The fake IMAP server did not start: '.$this->log());
    }

    public function port(): int
    {
        return $this->port;
    }

    public function log(): string
    {
        clearstatcache(true, $this->logFile);

        return is_file($this->logFile) ? (string) file_get_contents($this->logFile) : '';
    }

    /** Every command line the client sent, without the server's answers. */
    public function commands(): string
    {
        $lines = array_filter(
            explode("\n", $this->log()),
            static fn (string $line): bool => str_starts_with($line, 'C: ')
        );

        return implode("\n", $lines);
    }

    public function stop(): void
    {
        if (is_resource($this->process)) {
            proc_terminate($this->process);
            proc_close($this->process);
            $this->process = null;
        }

        foreach ((array) glob($this->directory.'/*') as $file) {
            @unlink((string) $file);
        }

        @rmdir($this->directory);
    }

    public function __destruct()
    {
        $this->stop();
    }
}
