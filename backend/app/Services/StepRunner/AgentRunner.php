<?php

namespace App\Services\StepRunner;

use App\Services\Agent\AgentClient;
use App\Support\StepBudget;

/**
 * Runs an AI agent, not a completion.
 *
 * The `ai` step asks a model for text. This one hands a task to an agent that
 * has tools: it reads files, runs commands, browses. That difference is also the
 * reason it is off by default — a workflow that can start an agent can reach
 * anything the backend process can reach.
 *
 * Two transports, because the two real cases differ:
 *
 * - `cli`  : `hermes -z "<prompt>"` on the machine running the worker. The
 *            agent has its own tools and its own configuration; nothing is
 *            passed but the prompt. Needs the binary installed where the worker
 *            runs — not inside the default Docker image.
 * - `http` : an OpenAI-compatible endpoint (`hermes proxy`, or any other agent
 *            that speaks that dialect). Works from a container, and is the seam
 *            where a second and third agent will plug in.
 *
 * Security posture, deliberately narrow:
 * - the prompt is an argv entry, never a shell string;
 * - no flags are accepted from the step config beyond model and toolsets — a
 *   workflow cannot pass `--yolo` or `--accept-hooks`;
 * - the child process gets a minimal environment (PATH, HOME, Windows' essentials),
 *   so the workspace's API keys are not inherited by whatever the agent runs;
 * - a timeout kills the process.
 */
class AgentRunner implements DescribesConfig, StepRunnerInterface
{
    public function __construct(private AgentClient $client) {}

    public function describe(): array
    {
        return [
            [
                'key' => 'provider',
                'label' => 'Provider',
                'type' => 'select',
                'options' => [
                    ['value' => 'hermes', 'label' => 'Hermes (CLI)'],
                    ['value' => 'openai-compatible', 'label' => 'OpenAI-compatible endpoint'],
                ],
            ],
            [
                'key' => 'prompt',
                'label' => 'Task',
                'type' => 'textarea',
                'required' => true,
                'placeholder' => 'Summarise today\'s failed runs and post them to Slack.',
            ],
            ['key' => 'transport', 'label' => 'Transport', 'type' => 'text', 'placeholder' => 'cli or http'],
            ['key' => 'base_url', 'label' => 'Base URL (http)', 'type' => 'text', 'placeholder' => 'http://127.0.0.1:8765/v1'],
            ['key' => 'model', 'label' => 'Model', 'type' => 'text', 'placeholder' => '(provider default)'],
            ['key' => 'toolsets', 'label' => 'Toolsets (cli)', 'type' => 'text', 'placeholder' => 'web,terminal'],
            ['key' => 'cwd', 'label' => 'Working directory', 'type' => 'text', 'placeholder' => '/srv/notes'],
            ['key' => 'timeout', 'label' => 'Timeout (seconds)', 'type' => 'number', 'placeholder' => '120'],
        ];
    }

    public function run(array $input, array $config): array
    {
        if (! config('workless.agent.enabled', false)) {
            return [
                'success' => false,
                'error' => 'The agent step is disabled on this instance. Set WORKLESS_AGENT_ENABLED=true to allow it: '
                    .'an agent runs commands and reads files on the worker machine.',
            ];
        }

        // The agent's own timeout is spent inside the worker's job: past the
        // budget the process is killed before the agent could answer.
        if ($over = StepBudget::violation('agent', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $prompt = trim((string) ($config['prompt'] ?? ''));

        if ($prompt === '') {
            return ['success' => false, 'error' => 'The agent step needs a prompt.'];
        }

        // The bridge dials whatever `base_url` names, on a member's word.
        $baseUrl = trim((string) ($config['base_url'] ?? ''));

        if ($baseUrl !== '') {
            $host = (string) parse_url($baseUrl, PHP_URL_HOST);

            if ($refusal = HttpTargetGuard::hostRefusal($host, 'base_url')) {
                return ['success' => false, 'error' => $refusal];
            }
        }

        return $this->client->run($prompt, [
            'provider' => $config['provider'] ?? config('workless.agent.provider', 'hermes'),
            'model' => $config['model'] ?? null,
            'toolsets' => $config['toolsets'] ?? null,
            'cwd' => $config['cwd'] ?? null,
            'base_url' => $config['base_url'] ?? null,
            'api_key' => $config['api_key'] ?? null,
            'timeout' => $config['timeout'] ?? null,
        ]);
    }
}
