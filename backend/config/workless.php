<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Node.js Configuration
    |--------------------------------------------------------------------------
    |
    | Path to the Node.js binary used by the CodeRunner for executing user
    | JavaScript in a sandboxed VM environment.
    |
    */
    // Node.js binary. Defaults to `node` on PATH so the container and any
    // Linux/macOS host work; set WORKLESS_NODE_PATH for a pinned absolute path.
    'node_path' => env('WORKLESS_NODE_PATH', 'node'),

    /*
    |--------------------------------------------------------------------------
    | Sandbox Script Path
    |--------------------------------------------------------------------------
    |
    | Path to the Node.js sandbox script that executes user code in an
    | isolated VM context with timeout.
    |
    */
    'sandbox_path' => env('WORKLESS_SANDBOX_PATH', resource_path('js/sandbox.cjs')),

    /*
    |--------------------------------------------------------------------------
    | Step Budget
    |--------------------------------------------------------------------------
    |
    | How many seconds a single step may ask from a worker. `docker-compose.yml`
    | gives the worker 600 s (`--timeout=600`) and the queue's `retry_after` is
    | 660; a step above this budget is not slow, it is impossible — the process
    | is killed mid-step. The API, the importer, `workless:validate` and the
    | runners refuse it with the same sentence.
    |
    */
    'step_budget_seconds' => (int) env('WORKLESS_STEP_BUDGET', 540),

    /*
    |--------------------------------------------------------------------------
    | Delays
    |--------------------------------------------------------------------------
    |
    | A `delay` up to `delay_inline_seconds` is slept inside the worker: a few
    | seconds are cheaper than a queue round trip. Above that the run is parked
    | and a new dispatcher job is queued for the wake time, so a one-hour wait
    | does not hold a worker for an hour.
    |
    | `delay_max_seconds` is the other end: a delay of ten years is a typo, not
    | an intent, and it is refused at write time (30 days by default).
    |
    */
    'delay_inline_seconds' => (int) env('WORKLESS_DELAY_INLINE', 30),

    'delay_max_seconds' => (int) env('WORKLESS_DELAY_MAX', 2_592_000),

    /*
    |--------------------------------------------------------------------------
    | Extra step types
    |--------------------------------------------------------------------------
    |
    | Map of `type => class-string`. Each class must implement
    | App\Services\StepRunner\StepRunnerInterface; it is resolved through the
    | container, so it may declare constructor dependencies. Entries here are
    | merged on top of the built-in runners and may override one (registering
    | `http_request` again replaces it for this instance).
    |
    | The builder does know them: GET /api/steps/types lists what this instance can
    | execute, the palette shows the configured ones under its own heading, and
    | they drag onto the canvas like any other step. A runner implementing
    | DescribesConfig gets a generated form; without a schema its config is edited
    | as raw JSON.
    |
    */
    // For containers: WORKLESS_STEPS='{"proof_echo":"App\\Services\\StepRunner\\ProofEchoRunner"}'
    'steps' => (array) json_decode((string) env('WORKLESS_STEPS', '[]'), true),

    /*
    |--------------------------------------------------------------------------
    | Execution retention
    |--------------------------------------------------------------------------
    |
    | Finished executions older than this many days are removed by the daily
    | `workless:purge-executions` command. 0 disables the purge.
    |
    */
    'retention_days' => (int) env('WORKLESS_RETENTION_DAYS', 30),

    /*
    |--------------------------------------------------------------------------
    | Ghost executions
    |--------------------------------------------------------------------------
    |
    | `workless:reap` turns an execution whose worker disappeared into a failed
    | one. The running cutoff has to stay above the longest a step may hold the
    | row (`WORKLESS_STEP_BUDGET`, 540 s); below it, a slow step would be killed
    | while it is still working. The pending cutoff is how long a queued run may
    | wait for a worker before its job is considered lost.
    |
    */
    'reap_minutes' => (int) env('WORKLESS_REAP_MINUTES', 30),
    'reap_pending_minutes' => (int) env('WORKLESS_REAP_PENDING_MINUTES', 60),

    /*
    |--------------------------------------------------------------------------
    | Approval deadline
    |--------------------------------------------------------------------------
    |
    | An approval that nobody answers would park its run forever: the run is
    | `paused`, the reaper ignored it and no alert mentioned it. Each request
    | carries `expires_at` (creation + this many hours); past it,
    | `workless:reap` fails the run with the reason and rings the workflow's
    | failure webhook, like any other failure.
    |
    */
    'approval_ttl_hours' => (int) env('WORKLESS_APPROVAL_TTL_HOURS', 72),

    /*
    |--------------------------------------------------------------------------
    | The `code` step
    |--------------------------------------------------------------------------
    |
    | Off by default, and deliberately so: a code step runs arbitrary
    | JavaScript in a Node process that shares the container's filesystem and
    | network. `vm` is a module-loading context, not a security boundary
    | (Node's own documentation says so), so on an instance with more than one
    | workspace a workflow could read another workspace's encrypted credentials.
    |
    | Turn it on for a single-tenant install where you trust every workflow
    | author, or run Workless in a container that has nothing else in it.
    |
    */
    'code_step' => [
        'enabled' => (bool) env('WORKLESS_CODE_STEP_ENABLED', false),

        // Where the code runs. Set (the compose stack points it at the
        // `sandbox` service: internal network, read-only root, no caps,
        // memory/cpu/pids capped) and the runner POSTs to `<url>/run`.
        'sandbox_url' => env('WORKLESS_SANDBOX_URL', ''),

        // With no sandbox service, the step is REFUSED by default: the bundled
        // node:vm script on the worker shares its filesystem and network, so it
        // is a fallback an operator accepts by name (true), never the silent
        // default of "enabled".
        'vm_fallback' => (bool) env('WORKLESS_CODE_STEP_VM_FALLBACK', false),
    ],

    /*
    |--------------------------------------------------------------------------
    | Agent step
    |--------------------------------------------------------------------------
    |
    | Off by default, and for the same reason as the code step, only more so: an
    | agent runs commands and reads files on the worker machine. The `cli`
    | transport needs the binary where the worker runs — not inside the default
    | Docker image; use the `http` transport from a container.
    |
    | 'binary' may be a path or a command with arguments ("php fake-agent.php").
    |
    */
    'agent' => [
        'enabled' => (bool) env('WORKLESS_AGENT_ENABLED', false),
        // `hermes` runs the binary; `openai-compatible` talks HTTP to anything
        // that answers /chat/completions — the only transport available from a
        // container, where the binary is not installed.
        'provider' => env('WORKLESS_AGENT_PROVIDER', 'hermes'),
        'binary' => env('WORKLESS_AGENT_BINARY', 'hermes'),
        'base_url' => env('WORKLESS_AGENT_BASE_URL'),
        'timeout' => (int) env('WORKLESS_AGENT_TIMEOUT', 120),
        'api_key' => env('WORKLESS_AGENT_API_KEY'),
        // No default: `-m` means "use this model name", and inventing one
        // makes the agent exit 2. Unset = the agent's own configured model.
        'model' => env('WORKLESS_AGENT_MODEL'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Shared audit documents
    |--------------------------------------------------------------------------
    |
    | `POST /api/executions/{id}/audit/share` mints a signed, expiring link to the
    | run's document. The link needs no account: it is meant to be pasted into a
    | ticket or an email. Revoking clears the run's secret, which the URL carries,
    | so every link ever minted for that run stops working at once.
    |
    */

    /*
    |--------------------------------------------------------------------------
    | database_query
    |--------------------------------------------------------------------------
    |
    | The step reads declared datasets (executions, workflows, steps) with the
    | workspace injected by the runner, so a config cannot name another tenant's
    | rows. Free SQL is the escape hatch for a **single-tenant** instance: turning
    | it on means every workflow author can read the whole database.
    |
    */

    'database' => [
        'allow_raw_query' => (bool) env('WORKLESS_DATABASE_RAW_QUERY', false),
    ],

    'audit' => [
        'share_days' => (int) env('WORKLESS_AUDIT_SHARE_DAYS', 7),
    ],

    /*
    |--------------------------------------------------------------------------
    | Assistant section
    |--------------------------------------------------------------------------
    |
    | A human talking to the agent, from the dashboard. Separate from the agent
    | step because the risks differ: there, a workflow starts an agent; here, a
    | person is present and reads the answer. It still needs the agent to be
    | enabled, since it is the same binary and the same transports.
    |
    */
    'assistant' => [
        'enabled' => (bool) env('WORKLESS_ASSISTANT_ENABLED', false),
        'timeout' => (int) env('WORKLESS_ASSISTANT_TIMEOUT', 180),
        // The agent may ask Workless to run, cancel or re-deploy a workflow. The
        // action is parsed, scoped to the workspace and executed server-side.
        // Set to false for a read-only assistant.
        'actions' => (bool) env('WORKLESS_ASSISTANT_ACTIONS', true),
        // The prompt has a ceiling, and it is a decision rather than an accident
        // of `oneLine()`. History is filled newest-first until this many
        // characters, then what did not fit is dropped and said out loud. The
        // current question is never cut: it is what the user asked.
        'prompt_max' => (int) env('WORKLESS_ASSISTANT_PROMPT_MAX', 12000),
        // A message runs an agent, so the ceiling is about what the call costs,
        // not about how fast a client may write. Six a minute is eight times a
        // human pace and leaves the worker (and the bridge behind it) breathing.
        'rate_limit' => (int) env('WORKLESS_ASSISTANT_RATE_LIMIT', 6),
    ],

    /*
    |--------------------------------------------------------------------------
    | Outbound HTTP
    |--------------------------------------------------------------------------
    |
    | A workflow author is a member, not an operator, so `http_request` refuses
    | loopback, private, link-local and unique-local targets — checked after DNS
    | resolution — and does not follow redirects. A self-hosted instance that
    | needs to call its own LAN sets WORKLESS_HTTP_ALLOW_PRIVATE=true and accepts
    | that every workflow author can then reach that LAN too.
    |
    */
    'http' => [
        'allow_private' => (bool) env('WORKLESS_HTTP_ALLOW_PRIVATE', false),
    ],

    /*
    |--------------------------------------------------------------------------
    | Metrics
    |--------------------------------------------------------------------------
    |
    | `GET /api/metrics` returns Prometheus text: counts per status, queue depth,
    | and whether the code step is enabled. Aggregate only — no names, no
    | payloads. Set to false to make the endpoint answer 404.
    |
    */
    'metrics' => [
        'enabled' => (bool) env('WORKLESS_METRICS_ENABLED', true),
        // The scrape route has no token, so a loop is the threat, not a scraper:
        // Prometheus asks once every 15-60s, 60/min leaves room for a few hosts.
        'rate_limit' => (int) env('WORKLESS_METRICS_RATE_LIMIT', 60),
    ],

    /*
    |--------------------------------------------------------------------------
    | Rate limits
    |--------------------------------------------------------------------------
    |
    | Requests per minute for the authenticated API (per token/user) and for
    | the work-creating writes (execute/retry/replay/import), which are capped
    | tighter so one client cannot grow the queue without bound.
    |
    */
    'rate_limits' => [
        'api' => (int) env('WORKLESS_RATE_LIMIT_API', 120),
        'api_write' => (int) env('WORKLESS_RATE_LIMIT_API_WRITE', 60),
    ],

    /*
    |--------------------------------------------------------------------------
    | Frontend URL
    |--------------------------------------------------------------------------
    |
    | Where the web client is served. The password-reset link sent by email —
    | and printed by `workless:reset-password` when no mail is configured —
    | points at the SPA route that reads the token from the query string.
    |
    */
    'frontend_url' => env('FRONTEND_URL', 'http://localhost:3000'),
];
