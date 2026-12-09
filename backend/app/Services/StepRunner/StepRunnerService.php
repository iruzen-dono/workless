<?php

namespace App\Services\StepRunner;

use App\Jobs\DispatcherJob;
use App\Services\Integrations\IntegrationResolver;
use InvalidArgumentException;

class StepRunnerService
{
    private array $runners = [];

    private IntegrationResolver $integrations;

    public function __construct(?IntegrationResolver $integrations = null)
    {
        // Resolved from the container so an application (or a test) can swap
        // the credential source without subclassing this service.
        $this->integrations = $integrations ?? app(IntegrationResolver::class);

        $this->runners = $this->builtIn();

        $this->registerConfigured(config('workless.steps', []));
    }

    /**
     * The types that ship with Workless.
     *
     * Kept in one place on purpose: adding a step type is still a code change,
     * but nothing else in the engine assumes this list. Anything listed in
     * `workless.steps` is merged on top of it, and may override an entry.
     *
     * @return array<string, StepRunnerInterface>
     */
    protected function builtIn(): array
    {
        return [
            'http_request' => new HttpRequestRunner,
            'condition' => new ConditionRunner,
            'delay' => new DelayRunner,
            'email' => new EmailRunner,
            'email_send' => new EmailRunner,
            'discord_message' => new DiscordRunner,
            'slack_message' => new SlackRunner,
            'telegram_message' => new TelegramRunner,
            'whatsapp_message' => new WhatsAppRunner,
            'transform' => new TransformRunner,
            'error_handler' => new ErrorHandlerRunner,
            'code' => new CodeRunner,
            'approval' => new ApprovalRunner,
            'ai' => new AiRunner,
            'database_query' => new DatabaseQueryRunner,
            'sub_workflow' => new SubWorkflowRunner,
            'file_upload' => new FileUploadRunner,
            'image' => new ImageRunner,
            'loop' => new LoopRunner,
            'mail_list' => new MailListRunner,
            'mail_fetch' => new MailFetchRunner,

            // An agent, not a completion: off by default (WORKLESS_AGENT_ENABLED).
            // Resolved from the container: its transports are shared with the
            // Assistant section.
            'agent' => app(AgentRunner::class),
        ];
    }

    /**
     * Instantiate the runners declared in `config/workless.php` under `steps`.
     *
     * The value is a map of `type => class-string`. Classes are resolved through
     * the container, so a third-party runner may declare constructor
     * dependencies. A class that does not implement StepRunnerInterface is a
     * configuration error: it fails loudly at boot instead of at the first run.
     *
     * @param  array<string, class-string>  $configured
     */
    protected function registerConfigured(array $configured): void
    {
        foreach ($configured as $type => $class) {
            $runner = app($class);

            if (! $runner instanceof StepRunnerInterface) {
                throw new InvalidArgumentException(
                    "Step type \"{$type}\" is registered with {$class}, which does not implement "
                    .StepRunnerInterface::class.'.'
                );
            }

            $this->runners[(string) $type] = $runner;
        }
    }

    /**
     * The fields a type declares, or an empty list when it says nothing.
     *
     * The builder renders these as a form; a runner that does not describe
     * itself still works, its node is edited as raw JSON.
     *
     * @return list<array<string, mixed>>
     */
    public function describe(string $type): array
    {
        $runner = $this->runners[$type] ?? null;

        return $runner instanceof DescribesConfig ? $runner->describe() : [];
    }

    /**
     * The types that ship with Workless, without the configured ones.
     *
     * @return list<string>
     */
    public function builtInTypes(): array
    {
        return array_keys($this->builtIn());
    }

    /**
     * Every step type that can actually be executed.
     *
     * @return list<string>
     */
    public function types(): array
    {
        return array_keys($this->runners);
    }

    /**
     * Every step type that is valid on a workflow: the runnable types above
     * plus the trigger types DispatcherJob resolves as entry points.
     *
     * @return list<string>
     */
    public function validStepTypes(): array
    {
        return array_values(array_unique(array_merge($this->types(), DispatcherJob::TRIGGER_TYPES)));
    }

    /**
     * Register a custom runner for a step type.
     */
    public function register(string $type, StepRunnerInterface $runner): void
    {
        $this->runners[$type] = $runner;
    }

    /**
     * Does this step type leave the machine when it runs?
     *
     * The dispatcher asks before running: a type that says yes is checked
     * against the effect ledger, so a replay does not send a mail its source
     * already sent. The runner declares it — the engine cannot guess whether a
     * request is a read or a write.
     */
    public function hasOutboundEffect(string $type): bool
    {
        return ($this->runners[$type] ?? null) instanceof HasOutboundEffect;
    }

    /**
     * The word the ledger stores for that type (`email`, `slack`, …).
     */
    public function effectKind(string $type): string
    {
        $runner = $this->runners[$type] ?? null;

        return $runner instanceof HasOutboundEffect ? $runner->effectKind() : 'unknown';
    }

    /**
     * Run a step by its type.
     *
     * @param  string  $type  The step type (e.g., 'http_request', 'condition', etc.)
     * @param  array  $input  The input data from previous steps
     * @param  array  $config  The step configuration
     * @return array The result of the step execution
     */
    public function run(string $type, array $input, array $config, ?int $workspaceId = null, ?string $effectScope = null): array
    {
        $runner = $this->runners[$type] ?? null;

        if (! $runner) {
            throw new InvalidArgumentException("No runner registered for step type: {$type}");
        }

        if ($runner instanceof InheritsEffectScope) {
            // A runner that starts another execution hands it the identity of the
            // step that called it: the child's sends then join the same ledger,
            // so replaying the parent does not re-send them (#155).
            $runner->forEffectScope($effectScope);
        }

        if ($runner instanceof WorkspaceAware) {
            // The runner is shared across steps and executions, so the tenant is
            // set on every call: a step must never inherit the previous one's.
            $runner->forWorkspace($workspaceId);
        }

        // Credentials live once per workspace on the integrations page; a step
        // only carries what it overrides.
        $config = $this->integrations->apply($type, $config, $workspaceId);

        return $runner->run($input, $config);
    }
}
