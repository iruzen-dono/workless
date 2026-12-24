<?php

namespace App\Services;

use App\Models\AssistantMessage;
use App\Models\AssistantSetting;
use App\Models\Execution;
use App\Models\User;
use App\Models\Workspace;
use App\Services\Agent\AgentClient;
use App\Services\Assistant\AssistantActions;
use App\Services\StepRunner\AiRunner;
use App\Services\StepRunner\HttpTargetGuard;
use Illuminate\Support\Collection;

/**
 * The Assistant section: a human talking to the agent, with this workspace's
 * data in front of it.
 *
 * Two things make it different from a chat box wired to an API:
 * - the agent receives the workspace as context (workflows, recent runs, their
 *   errors), so "why did the nightly run fail" is answerable without pasting
 *   anything;
 * - the conversation is stored, so the next question knows the previous ones.
 *
 * What it can do is act, within one closed list: the agent ends its answer with a
 * structured block, `AssistantService` checks the workspace, runs it, and reports
 * the real outcome. Everything outside that list is a read. Saying so in the
 * prompt is not politeness — an agent that claims it cancelled a run when it only
 * talked about it is worse than one that answers "I cannot".
 */
class AssistantService
{
    /** How many previous messages travel with a new question. */
    private const HISTORY = 12;

    public function __construct(
        private AgentClient $client,
        private AssistantActions $actions,
    ) {}

    /**
     * Whether the Assistant answers in this workspace.
     *
     * The instance switch is the master: WORKLESS_ASSISTANT_ENABLED. Below it,
     * a workspace that brought its own provider key needs no local agent —
     * nothing runs on this host to answer. Every other path (the env agent, a
     * Hermes or Claude Code CLI, an HTTP bridge) goes through the agent
     * transport and stays behind WORKLESS_AGENT_ENABLED.
     */
    public function enabled(?Workspace $workspace = null): bool
    {
        if (! config('workless.assistant.enabled', false)) {
            return false;
        }

        if ($workspace !== null && $this->backend($workspace)['type'] === 'api') {
            return true;
        }

        return (bool) config('workless.agent.enabled', false);
    }

    /**
     * How this workspace reaches its model.
     *
     * `env` (the instance's WORKLESS_AGENT_* configuration) unless the
     * workspace saved its own answer: an agent (Hermes, Claude Code, HTTP
     * bridge) or a provider key.
     *
     * @return array{type: string, agent?: array<string, mixed>, api?: array<string, mixed>}
     */
    public function backend(Workspace $workspace): array
    {
        $setting = AssistantSetting::query()->where('workspace_id', $workspace->id)->first();

        if ($setting === null || $setting->backend === 'env') {
            return ['type' => 'env'];
        }

        $config = $setting->config ?? [];

        if ($setting->backend === 'api') {
            return ['type' => 'api', 'api' => $config['api'] ?? []];
        }

        return ['type' => 'agent', 'agent' => $config['agent'] ?? []];
    }

    /**
     * Answer through a workspace's own agent: CLI or HTTP bridge.
     *
     * @param  array<string, mixed>  $agent
     * @return array<string, mixed>
     */
    private function askAgent(string $prompt, array $agent, int $timeout): array
    {
        $options = $this->agentOptions($agent, $timeout);

        // A workspace picks this URL; the instance's env URL is the operator's.
        // The same guard as the `agent` step holds: no request forgery through
        // the Assistant.
        if (($options['provider'] ?? '') === 'openai-compatible') {
            $host = (string) parse_url((string) ($options['base_url'] ?? ''), PHP_URL_HOST);

            if ($refusal = HttpTargetGuard::hostRefusal($host, 'base_url')) {
                return ['success' => false, 'error' => $refusal];
            }
        }

        return $this->client->run($prompt, $options);
    }

    /**
     * Options for AgentClient from a workspace's `agent` block: a CLI kind
     * (hermes, claude_code) or an HTTP endpoint (the bridge).
     *
     * @param  array<string, mixed>  $agent
     * @return array<string, mixed>
     */
    private function agentOptions(array $agent, int $timeout): array
    {
        $kind = (string) ($agent['kind'] ?? 'hermes');

        if ($kind === 'http') {
            return [
                'provider' => 'openai-compatible',
                'base_url' => (string) ($agent['base_url'] ?? ''),
                'api_key' => (string) ($agent['api_key'] ?? ''),
                'model' => ($agent['model'] ?? '') !== '' ? $agent['model'] : null,
                'timeout' => $timeout,
            ];
        }

        return [
            'provider' => $kind, // hermes | claude_code
            'binary' => (string) ($agent['binary'] ?? ''),
            'model' => ($agent['model'] ?? '') !== '' ? $agent['model'] : null,
            'timeout' => $timeout,
        ];
    }

    /**
     * A provider key answers the same prompt as an agent: one completion, no
     * shell, no bridge. The step runner holds the five dialects and the
     * outbound guard, so it does the call; the prompt is already final and
     * goes in verbatim (`complete`, not `run`).
     *
     * @param  array<string, mixed>  $api
     * @return array<string, mixed>
     */
    private function askProvider(string $prompt, array $api, int $timeout): array
    {
        $provider = (string) ($api['provider'] ?? 'anthropic');

        $result = app(AiRunner::class)->complete($prompt, null, [
            'provider' => $provider,
            'api_key' => (string) ($api['api_key'] ?? ''),
            'model' => (string) ($api['model'] ?? ''),
            'base_url' => (string) ($api['base_url'] ?? ''),
            'max_tokens' => 2048,
            'timeout' => $timeout,
        ]);

        if (($result['success'] ?? false) !== true) {
            return [
                'success' => false,
                'error' => (string) ($result['error'] ?? 'The provider returned no answer.'),
            ];
        }

        return [
            'success' => true,
            'text' => (string) ($result['data']['response'] ?? ''),
            'transport' => $provider,
            // The provider already reports what the question cost; it used to be
            // dropped here, leaving no way to see what a workspace consumes.
            'usage' => $result['data']['usage'] ?? null,
        ];
    }

    /**
     * Same call, but the provider's chunks are handed to $onDelta as they arrive.
     *
     * @param  array<string, mixed>  $api
     * @param  callable(string): void  $onDelta
     * @return array<string, mixed>
     */
    private function askProviderStream(string $prompt, array $api, int $timeout, callable $onDelta): array
    {
        $provider = (string) ($api['provider'] ?? 'anthropic');

        $result = app(AiRunner::class)->stream($prompt, null, [
            'provider' => $provider,
            'api_key' => (string) ($api['api_key'] ?? ''),
            'model' => (string) ($api['model'] ?? ''),
            'base_url' => (string) ($api['base_url'] ?? ''),
            'max_tokens' => 2048,
            'timeout' => $timeout,
        ], $onDelta);

        if (($result['success'] ?? false) !== true) {
            return [
                'success' => false,
                'error' => (string) ($result['error'] ?? 'The provider returned no answer.'),
            ];
        }

        return [
            'success' => true,
            'text' => (string) ($result['data']['response'] ?? ''),
            'transport' => $provider,
            'usage' => $result['data']['usage'] ?? null,
        ];
    }

    /**
     * @param  (callable(string): void)|null  $onDelta  receive the provider's chunks as they arrive
     * @return list<AssistantMessage> the question, the answer, and the action
     *                                the answer asked for, if any
     */
    public function ask(Workspace $workspace, User $user, string $content, ?callable $onDelta = null): array
    {
        $question = AssistantMessage::create([
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
            'role' => 'user',
            'content' => $content,
        ]);

        $history = AssistantMessage::query()
            ->where('workspace_id', $workspace->id)
            ->where('user_id', $user->id)
            ->where('id', '<', $question->id)
            ->latest('id')
            ->limit(self::HISTORY)
            ->get()
            ->reverse();

        $started = microtime(true);
        $prompt = $this->prompt($workspace, $history, $content);
        $timeout = (int) config('workless.assistant.timeout', 180);

        // The workspace may bring its own backend (an agent it picked, or a
        // provider key); without one, the instance's configuration applies —
        // the binary where the worker runs, or an HTTP endpoint (a container
        // has no hermes binary).
        $backend = $this->backend($workspace);

        $result = match ($backend['type']) {
            // A provider key is the one transport that can stream: an agent CLI
            // answers once, at the end. With no callback the plain call is used.
            'api' => $onDelta !== null
                ? $this->askProviderStream($prompt, $backend['api'] ?? [], $timeout, $onDelta)
                : $this->askProvider($prompt, $backend['api'] ?? [], $timeout),
            'agent' => $this->askAgent($prompt, $backend['agent'] ?? [], $timeout),
            default => $this->client->run($prompt, [
                'provider' => config('workless.agent.provider', 'hermes'),
                'base_url' => config('workless.agent.base_url'),
                'model' => config('workless.agent.model'),
                'timeout' => $timeout,
            ]),
        };

        $raw = $result['success']
            ? (string) $result['text']
            : 'The agent could not answer: '.($result['error'] ?? 'unknown error');

        $parsed = $result['success'] ? $this->actions->parse($raw) : ['action' => null, 'text' => $raw];

        $answer = AssistantMessage::create([
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
            'role' => 'assistant',
            'content' => $parsed['text'] !== '' ? $parsed['text'] : $raw,
            'transport' => $result['transport'] ?? null,
            'duration_ms' => (int) round((microtime(true) - $started) * 1000),
            'error' => $result['success'] ? null : ($result['error'] ?? null),
            // NULL when the transport does not report usage (an agent CLI), which
            // is not the same as zero.
            'tokens_in' => isset($result['usage']['prompt_tokens']) ? (int) $result['usage']['prompt_tokens'] : null,
            'tokens_out' => isset($result['usage']['completion_tokens']) ? (int) $result['usage']['completion_tokens'] : null,
        ]);

        $messages = [$question, $answer];

        if ($parsed['action'] === null) {
            return $messages;
        }

        // The block is executed server-side and its real outcome is stored: the
        // conversation shows what happened, not what the agent said would.
        $outcome = config('workless.assistant.actions', true)
            ? $this->actions->execute($parsed['action'], $workspace, $user)
            : [
                'ok' => false,
                'summary' => 'Action refusée : les actions de l\'assistant sont désactivées sur cette instance.',
                'data' => ['action' => (string) $parsed['action']['action'], 'ok' => false, 'error' => 'actions_disabled'],
            ];

        $messages[] = AssistantMessage::create([
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
            'role' => 'action',
            'content' => $outcome['summary'],
            'data' => $outcome['data'] + ['params' => $parsed['action'], 'user_id' => $user->id],
        ]);

        return $messages;
    }

    /**
     * Try the engine a workspace would reach, without writing a message.
     *
     * One tiny prompt through the same transport ask() uses — the instance
     * agent, the workspace's agent, or its provider key — and the round trip in
     * milliseconds. The settings panel's "Tester" button reads this, so an
     * admin sees the transport's own refusal before saving a config that would
     * only fail on the next real question.
     *
     * @param  array{type: string, agent?: array<string, mixed>, api?: array<string, mixed>}  $backend
     * @return array{ok: bool, latency_ms: int, transport?: string, reply?: string, error?: string}
     */
    public function probe(array $backend, int $timeout = 60): array
    {
        $prompt = 'Réponds juste : ok';
        $started = microtime(true);

        $result = match ($backend['type']) {
            'api' => $this->askProvider($prompt, $backend['api'] ?? [], $timeout),
            'agent' => $this->askAgent($prompt, $backend['agent'] ?? [], $timeout),
            default => $this->client->run($prompt, [
                'provider' => config('workless.agent.provider', 'hermes'),
                'base_url' => config('workless.agent.base_url'),
                'model' => config('workless.agent.model'),
                'timeout' => $timeout,
            ]),
        };

        $latency = (int) round((microtime(true) - $started) * 1000);

        if (($result['success'] ?? false) !== true) {
            return [
                'ok' => false,
                'latency_ms' => $latency,
                'error' => (string) ($result['error'] ?? 'unknown error'),
            ];
        }

        return [
            'ok' => true,
            'latency_ms' => $latency,
            'transport' => (string) ($result['transport'] ?? $backend['type']),
            'reply' => mb_substr(trim((string) ($result['text'] ?? '')), 0, 200),
        ];
    }

    public function reset(Workspace $workspace, User $user): int
    {
        return AssistantMessage::query()
            ->where('workspace_id', $workspace->id)
            ->where('user_id', $user->id)
            ->delete();
    }

    /**
     * The prompt is built here rather than in the page: whatever the interface
     * becomes, the agent must receive the same facts.
     *
     * @param  Collection<int, AssistantMessage>  $history
     */
    public function prompt(Workspace $workspace, $history, string $content): string
    {
        $lines = [
            'You are the Assistant of a self-hosted Workless instance.',
            'Workless is a workflow engine: workflows are graphs of steps, executions are runs of a',
            'pinned version of that graph, and every step keeps its own result.',
            '',
            'How to answer:',
            '- Be direct and concrete. Use the ids below when you mention a workflow or an execution.',
            '- The data below is the truth; if it does not contain the answer, say so instead of guessing.',
            '- Answer in the language the user writes in.',
            '',
            'Acting:',
            'You can act on this workspace, but only when the user asks for it. To do so, end your',
            'answer with exactly one block and nothing after it:',
            '',
            '```workless',
            '{"action":"run_workflow","workflow_id":0}',
            '```',
            '',
            'Replace 0 with an id from the list below; 0 is a placeholder and is refused.',
            '',
            'Available actions:',
            '- run_workflow {workflow_id, input?} — start a run of that workflow;',
            '- cancel_execution {execution_id} — cancel a pending, running or paused run;',
            '- set_workflow_status {workflow_id, status} — status is active, draft or archived.',
            '',
            'Rules: never invent an id, use the ones listed above; one action per answer; emit no',
            'block when the user only asks a question; Workless executes the block and shows the',
            'real result to the user, so never claim an outcome you were not given.',
            '',
            'Workspace: '.$workspace->name,
            $this->workflowsContext($workspace),
            $this->executionsContext($workspace),
        ];

        // The question is never cut — it is what the user came to ask — and the
        // fixed part (instructions, workflows, executions) is bounded by config,
        // so the only thing that can grow without limit is the history.
        $tail = ['', 'User: '.$content];
        $budget = (int) config('workless.assistant.prompt_max', 12000);

        $kept = [];
        $omitted = 0;

        if ($history->isNotEmpty()) {
            // The conversation block has a head of its own — "Conversation so
            // far:" and, when turns are dropped, the note announcing it. That
            // head comes out of the same budget, not on top of it. The note
            // names a count, so the pass repeats until the count settles.
            $fixed = strlen(implode("\n", [...$lines, ...$tail])) + strlen("\n\nConversation so far:");

            for ($pass = 0; $pass <= $history->count(); $pass++) {
                $room = $budget - $fixed - ($omitted > 0 ? strlen("\n({$omitted} earlier turn(s) omitted for length)") : 0);
                $kept = [];

                // Newest first: a turn from three exchanges ago is worth less
                // than the one just before the question.
                foreach ($history->reverse() as $message) {
                    // An action message was not said by the agent: labelling it
                    // "You" would teach the model that it had already acted.
                    $label = match ($message->role) {
                        'user' => 'User: ',
                        'action' => 'Workless: ',
                        default => 'You: ',
                    };

                    $line = $label.$this->oneLine($message->content);

                    if (strlen($line) + 1 > $room) {
                        break;
                    }

                    $room -= strlen($line) + 1;
                    array_unshift($kept, $line);
                }

                $count = $history->count() - count($kept);

                if ($count === $omitted) {
                    break;
                }

                $omitted = $count;
            }
        }

        if ($kept !== [] || $omitted > 0) {
            $lines[] = '';
            $lines[] = 'Conversation so far:';

            // Saying it is better than a silent 96k context: the model knows the
            // thread has gaps, and so does the user reading the transcript.
            if ($omitted > 0) {
                $lines[] = "({$omitted} earlier turn(s) omitted for length)";
            }

            $lines = [...$lines, ...$kept];
        }

        return implode("\n", [...$lines, ...$tail]);
    }

    private function workflowsContext(Workspace $workspace): string
    {
        $workflows = $workspace->workflows()
            ->withCount('steps')
            ->orderBy('name')
            ->limit(25)
            ->get();

        if ($workflows->isEmpty()) {
            return "Workflows: none yet.\n";
        }

        $lines = ['Workflows (id, name, status, steps):'];

        foreach ($workflows as $workflow) {
            $lines[] = "- #{$workflow->id} {$workflow->name} — {$workflow->status}, {$workflow->steps_count} step(s)";
        }

        return implode("\n", $lines)."\n";
    }

    private function executionsContext(Workspace $workspace): string
    {
        // Workspace owns workflows, workflows own executions: the scope is the
        // subquery, not a relation that does not exist.
        $executions = Execution::query()
            ->whereIn('workflow_id', $workspace->workflows()->select('id'))
            ->with('workflow:id,name')
            ->latest('id')
            ->limit(5)
            ->get();

        if ($executions->isEmpty()) {
            return "Recent executions: none.\n";
        }

        $lines = ['Recent executions (id, workflow, status, error):'];

        foreach ($executions as $execution) {
            $error = $execution->error_message ? ' — '.$this->oneLine($execution->error_message, 120) : '';
            $lines[] = "- #{$execution->id} {$execution->workflow?->name} — {$execution->status}{$error}";
        }

        return implode("\n", $lines)."\n";
    }

    private function oneLine(string $value, int $limit = 200): string
    {
        $flat = preg_replace('/\s+/', ' ', trim($value)) ?? '';

        return mb_strlen($flat) > $limit ? mb_substr($flat, 0, $limit).'…' : $flat;
    }
}
