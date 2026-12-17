<?php

namespace App\Services\StepRunner;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class CodeRunner implements DescribesConfig, StepRunnerInterface
{
    private string $nodePath;

    private string $sandboxPath;

    public function __construct()
    {
        // Full path to Node.js — avoids Windows PATH resolution issues
        $this->nodePath = config('workless.node_path', 'C:\\Program Files\\nodejs\\node.exe');
        $this->sandboxPath = config('workless.sandbox_path', resource_path('js/sandbox.cjs'));
    }

    public function run(array $input, array $config, array $step = []): array
    {
        // Disabled by default: a workflow author is a member, not an operator.
        // See config/workless.php and README#known-limitations.
        if (! config('workless.code_step.enabled')) {
            return [
                'success' => false,
                'error' => 'The code step is disabled on this instance. Set WORKLESS_CODE_STEP_ENABLED=true to allow it: the code runs in the `sandbox` service (no network route, read-only, capped) when one is configured; without one the step refuses unless WORKLESS_CODE_STEP_VM_FALLBACK=true accepts the in-worker Node vm.',
            ];
        }

        $code = $config['code'] ?? '';

        if (empty($code)) {
            return [
                'success' => false,
                'error' => 'No code provided',
            ];
        }

        $timeout = min((int) ($config['timeout'] ?? 5000), 30000);

        $url = rtrim((string) config('workless.code_step.sandbox_url', ''), '/');

        // Where the code runs is a deployment choice: the compose stack gives
        // the worker a `sandbox` service on an internal network. Without one
        // the step is refused — the bundled Node vm shares the worker's
        // filesystem and network and is not a boundary, so accepting it is an
        // opt-in (`WORKLESS_CODE_STEP_VM_FALLBACK=true`), not the default.
        if ($url !== '') {
            return $this->throughSandboxService($url, $code, $input, $timeout);
        }

        if (! config('workless.code_step.vm_fallback')) {
            return [
                'success' => false,
                'error' => 'The code step needs a sandbox service: set WORKLESS_SANDBOX_URL (the compose stack provides one). Accept the in-worker node:vm fallback — which shares the worker\'s filesystem and network and is not a boundary — with WORKLESS_CODE_STEP_VM_FALLBACK=true.',
            ];
        }

        return $this->inLocalVm($code, $input, $timeout);
    }

    /**
     * POST {code, input, timeout} to `<sandbox_url>/run` and read the answer.
     *
     * The address is instance configuration, not something a member writes —
     * no target guard here. The container is the boundary: the compose network
     * is `internal`, the root filesystem read-only, capabilities dropped and
     * memory / cpu / pids capped.
     */
    private function throughSandboxService(string $url, string $code, array $input, int $timeout): array
    {
        $start = microtime(true);

        try {
            $response = Http::timeout((int) ceil($timeout / 1000) + 5)
                ->acceptJson()
                ->asJson()
                ->post($url.'/run', [
                    'code' => $code,
                    'input' => $input,
                    'timeout' => $timeout,
                ]);
        } catch (ConnectionException $e) {
            Log::warning('CodeRunner: sandbox service unreachable', ['url' => $url]);

            return [
                'success' => false,
                'error' => "The code sandbox is unreachable at {$url}: is the sandbox service running? (docker compose ps sandbox)",
            ];
        }

        if (! $response->successful()) {
            Log::warning('CodeRunner: sandbox answered an error', ['status' => $response->status()]);

            return [
                'success' => false,
                'error' => "The code sandbox answered HTTP {$response->status()}.",
            ];
        }

        $result = $response->json();

        if (! is_array($result) || ! isset($result['success'])) {
            return [
                'success' => false,
                'error' => 'The code sandbox returned a body that is not a result.',
            ];
        }

        if (! isset($result['duration_ms'])) {
            $result['duration_ms'] = (int) round((microtime(true) - $start) * 1000);
        }

        return $result;
    }

    /**
     * The bundled fallback: a `node:vm` context in a child process on this
     * worker. Convenient, and not a security boundary — a host without the
     * sandbox service gets exactly what it asked for.
     */
    private function inLocalVm(string $code, array $input, int $timeout): array
    {
        $payload = json_encode([
            'code' => $code,
            'input' => $input,
            'timeout' => $timeout,
        ]);

        $startTime = microtime(true);

        // Write payload to temp file — avoids stdin pipe issues on Windows
        $tmpFile = tempnam(sys_get_temp_dir(), 'wl_');
        file_put_contents($tmpFile, $payload);

        $escapedSandbox = escapeshellarg($this->sandboxPath);
        $escapedTmp = escapeshellarg($tmpFile);
        $escapedNode = escapeshellarg($this->nodePath);
        $command = "{$escapedNode} {$escapedSandbox} {$escapedTmp} 2>&1";

        Log::debug('CodeRunner executing Node.js sandbox with temp file', ['node' => $this->nodePath]);

        $stdout = shell_exec($command);

        // Clean up temp file
        if (file_exists($tmpFile)) {
            @unlink($tmpFile);
        }

        $duration = (microtime(true) - $startTime) * 1000;

        if (empty($stdout)) {
            Log::warning('CodeRunner: Node process produced no output', ['command' => $command]);

            return [
                'success' => false,
                'error' => 'Sandbox process error: Empty output',
            ];
        }

        $result = json_decode($stdout, true);

        if (! $result || ! isset($result['success'])) {
            Log::warning('CodeRunner: Invalid sandbox output', ['stdout' => $stdout]);

            return [
                'success' => false,
                'error' => 'Invalid sandbox output: '.substr($stdout ?: '', 0, 200),
            ];
        }

        $result['duration_ms'] = (int) $duration;

        Log::debug('CodeRunner completed', [
            'success' => $result['success'],
            'duration_ms' => $duration,
        ]);

        return $result;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'code', 'label' => 'Code', 'type' => 'textarea', 'placeholder' => '// JavaScript exécuté dans le sandbox', 'help' => 'Le code tourne dans le service sandbox (conteneur sans route réseau) ; `return` fournit la sortie, `input` contient ce que l\'étape d\'avant a produit.'],
            ['key' => 'timeout', 'label' => 'Timeout (secondes)', 'type' => 'number', 'placeholder' => '5', 'help' => 'Le script est tué au-delà (30 s maximum).'],
        ];
    }
}
