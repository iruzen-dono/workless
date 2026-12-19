<?php

namespace App\Services\Agent;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use Illuminate\Http\Client\ConnectionException;
use Symfony\Component\Process\Exception\ProcessTimedOutException;
use Symfony\Component\Process\Process;

/**
 * How Workless talks to an agent — one place, two transports.
 *
 * The `agent` step and the Assistant section both need this: building the argv,
 * stripping the environment, killing on timeout, reading an OpenAI-compatible
 * answer. Written twice, one of the two would eventually forget the environment.
 */
class AgentClient
{
    /**
     * @param  array{provider?: string, transport?: string, model?: string, toolsets?: string,
     *               cwd?: string, base_url?: string, api_key?: string, timeout?: int}  $options
     * @return array{success: bool, text?: string, error?: string, transport?: string,
     *               exit_code?: int, stderr?: string}
     */
    public function run(string $prompt, array $options = []): array
    {
        if (($options['provider'] ?? 'hermes') === 'openai-compatible') {
            return $this->overHttp($prompt, $options);
        }

        return $this->overCli($prompt, $options);
    }

    private function overCli(string $prompt, array $options): array
    {
        $timeout = max(1, (int) ($options['timeout'] ?? config('workless.agent.timeout', 120)));
        $kind = (string) ($options['provider'] ?? 'hermes');

        $binary = trim((string) ($options['binary'] ?? ''));

        if ($binary === '' && $kind === 'claude_code') {
            $binary = 'claude';
        }

        $argv = $this->binary($binary !== '' ? $binary : null);

        if ($argv === []) {
            return ['success' => false, 'error' => 'No agent binary is configured (workless.agent.binary).'];
        }

        if ($kind === 'claude_code') {
            // Claude Code, print mode: the prompt is the argument of -p, the
            // answer lands on stdout. No -z/-t/--in: those are Hermes' flags.
            array_push($argv, '-p', $prompt);

            if (! empty($options['model'])) {
                array_push($argv, '--model', (string) $options['model']);
            }
        } else {
            $argv[] = '-z';
            $argv[] = $prompt;

            if (! empty($options['model'])) {
                array_push($argv, '-m', (string) $options['model']);
            }

            if (! empty($options['toolsets'])) {
                array_push($argv, '-t', (string) $options['toolsets']);
            }

            if (! empty($options['cwd'])) {
                array_push($argv, '--in', (string) $options['cwd']);
            }
        }

        $process = new Process($argv, $options['cwd'] ?? base_path(), $this->environment());
        $process->setTimeout($timeout);

        try {
            $process->run();
        } catch (ProcessTimedOutException) {
            return ['success' => false, 'error' => "The agent did not answer within {$timeout}s and was stopped."];
        }

        $stdout = trim($process->getOutput());
        $stderr = trim($process->getErrorOutput());

        if (! $process->isSuccessful()) {
            // Agents often explain themselves on stdout, not stderr — Hermes
            // prints "Model 'x' isn't available" there and exits 2. Reporting
            // only stderr produced "exited with code 2." and nothing to act on.
            $detail = $stderr !== '' ? $stderr : $stdout;

            return [
                'success' => false,
                'error' => 'The agent exited with code '.$process->getExitCode()
                    .($detail !== '' ? ': '.mb_substr($detail, 0, 500) : '.'),
                'exit_code' => $process->getExitCode(),
            ];
        }

        return [
            'success' => true,
            'text' => $stdout,
            'exit_code' => $process->getExitCode(),
            'stderr' => mb_substr($stderr, 0, 500),
            'transport' => 'cli',
        ];
    }

    private function overHttp(string $prompt, array $options): array
    {
        $base = rtrim((string) ($options['base_url'] ?? config('workless.agent.base_url', '')), '/');

        if ($base === '') {
            return ['success' => false, 'error' => 'The http transport needs a base_url.'];
        }

        $key = $options['api_key'] ?? config('workless.agent.api_key');

        $payload = [
            'model' => $options['model'] ?? config('workless.agent.model', 'hermes'),
            'messages' => $options['messages'] ?? [['role' => 'user', 'content' => $prompt]],
        ];

        try {
            $response = Outbound::client((int) ($options['timeout'] ?? config('workless.agent.timeout', 120)))
                ->withToken((string) $key)
                ->acceptJson()
                ->post($base.'/chat/completions', $payload);
        } catch (ConnectionException $e) {
            return ['success' => false, 'error' => 'Could not reach the agent endpoint: '.ConnectionFailure::summary($e)];
        }

        if (! $response->successful()) {
            return [
                'success' => false,
                'error' => "The agent endpoint answered HTTP {$response->status()}: ".mb_substr($response->body(), 0, 400),
            ];
        }

        $text = $response->json('choices.0.message.content');

        if (! is_string($text)) {
            return ['success' => false, 'error' => 'The agent endpoint returned no message content.'];
        }

        return ['success' => true, 'text' => $text, 'transport' => 'http'];
    }

    /**
     * @param  string|null  $binary  a workspace's own command, when it set one
     * @return list<string>
     */
    private function binary(?string $binary = null): array
    {
        if ($binary === null || trim($binary) === '') {
            $binary = config('workless.agent.binary', 'hermes');
        }

        if (is_array($binary)) {
            return array_values(array_map('strval', $binary));
        }

        // Space-separated so a test (or a wrapper such as `php fake.php`) can be
        // used without a shell: every token becomes one argv entry.
        return array_values(array_filter(explode(' ', (string) $binary), fn ($part) => $part !== ''));
    }

    /**
     * Only what a process needs to start. Inheriting the backend environment
     * would hand the workspace's API keys to everything the agent spawns.
     *
     * @return array<string, string>
     */
    private function environment(): array
    {
        $keep = ['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'SYSTEMROOT', 'TMP', 'TEMP', 'LANG', 'LC_ALL'];
        $env = [];

        foreach ($keep as $name) {
            $value = getenv($name);

            if ($value !== false && $value !== '') {
                $env[$name] = $value;
            }
        }

        return $env;
    }
}
