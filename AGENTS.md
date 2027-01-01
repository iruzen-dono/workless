# Workless — Agent Guide

Context file for coding agents working in this repository. Every statement here
is checkable in the tree; when something changes, change this file in the same
commit.

## Layout

```
sandbox/                the code step's container: Node vm behind POST /run
  server.cjs, runner.cjs  (internal network, read_only, cap_drop ALL, 128m/0.5cpu/128pids)
backend/                Laravel 13 API, owns the graph and runs it
  app/Http/Controllers/Api/   one controller per resource (18 files)
  app/Http/Middleware/        SetCurrentWorkspace, EnsureRole (role:admin), AuthenticateApiKey
  app/Jobs/DispatcherJob.php  the dispatch loop
  app/Models/                 19 Eloquent models
  app/Services/StepRunner/    one runner per step type + StepRunnerService
                              + HttpTargetGuard (URL parsing and pinning) and the
                              InheritsEffectScope contract for runners that start a run
  app/Services/Effects/       EffectLedger: one claim per outbound effect that succeeded
  app/Services/Notifications/ FailureNotifier (per run, threshold, missed schedule),
                              FailureThreshold (the rate rule, evaluated on the failing run)
  app/Support/                StepBudget (per-step ceilings), TargetAddress (judges an address)
  app/Services/Mail/          ImapMailbox: the IMAP client behind mail_list / mail_fetch
  app/Services/Agent/         AgentClient: the cli / http transports behind the agent step
                              and the Assistant
  app/Services/Approvals/     ApprovalExpiry: fails a run whose approval passed its deadline
  app/Services/ScheduleSync.php      keeps the schedules table in step with the graph
  app/Services/ExecutionStarter.php  creates an execution, pins the snapshot, dispatches
  app/Services/Integrations/  IntegrationResolver (workspace credentials → step config)
  app/Services/WorkflowSnapshot.php  pins the definition an execution runs
  app/Services/ExecutionReplay.php   replays a pinned definition on a throwaway copy
  app/Services/WorkflowDiff.php      field-by-field diff of two pinned definitions
  app/Console/Commands/       CheckSchedules, PurgeExecutions, SeedDemo, RunCommand,
                              TypesCommand, LogsCommand, AuditConditionsCommand, ValidateCommand,
                              ReapExecutions, ScheduleHealth, Heartbeat
  config/templates.php        the 8 starter workflows
  database/migrations/        55 migrations
  routes/api.php              93 routes under /api
  tests/Feature, tests/Unit   PHPUnit; the source of truth for behaviour
frontend/               Next.js 16 App Router client (React Flow canvas)
  src/lib/api.ts              typed client: bearer token, 401 handling, SSE reader
  src/store/workflowStore.ts  Zustand canvas store
  src/app/dashboard/          pages: workflows (canvas builder, version history), executions
                              (list, detail, compare with a field-level diff), analytics, queue,
                              schedules, approvals, integrations, keys, assistant
  src/components/ui/query-error.tsx  what a page shows when its query failed
  e2e/                        Playwright suite: 17 specs, 40 tests
desktop/                Tauri 2 client (Rust shell + React 19 webview, its own design)
                        docs/desktop.md, DESIGN.md, scripts/latest-json.mjs
docs/                   architecture.md, api.md, operations.md, design.md, steps.md, recipes.md,
                        desktop.md, agent-integration.md, RELEASING.md, deploy.md, audit.schema.json,
                        recipes/, demo.gif, cover.png, engine.svg
.github/workflows/      ci.yml (7 jobs) + codeql.yml (JS/TS) → 9 checks
WORKLESS.md             the full specification
```

## Commands

```bash
# backend
cd backend
php artisan test                                  # the suite
./vendor/bin/pint                                 # format; CI runs pint --test
php artisan route:list --path=api                 # 93 routes
php artisan workless:demo                         # demo workspace + run history

# the engine's own health (see docs/operations.md)
php artisan workless:reap --dry-run               # runs whose worker died
php artisan workless:schedule-health              # schedules that stopped firing
php artisan workless:heartbeat --show             # last scheduler tick

# tests against SQLite instead of PostgreSQL
DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test

# frontend
cd frontend
npm run lint        # ESLint: errors fail CI
npx tsc --noEmit
npx vitest run      # unit tests; CI runs them
npm run build       # must keep output: "standalone" for the Docker image
npm run test:e2e    # serves the standalone build on :3100, no dev server needed
```

With Docker: `make up`, `make test`, `make fmt`, `make demo`.

CI reports nine checks: seven jobs in `ci.yml` — backend (PostgreSQL service,
Pint then PHPUnit), frontend (lint, types, vitest, build), e2e (Playwright against
a real backend), docker (builds both images), `ops (promtool rules)`, desktop
(Tauri: tsc, vitest, vite build, `cargo check` on windows-latest) and `analyse
(PHP)` (PHPStan + Larastan, level 5, with a baseline that may only shrink) — plus
CodeQL for JavaScript/TypeScript (PHP is not a CodeQL language, so the job says
so). The e2e job is pinned to `ubuntu-24.04`: on 26.04, `playwright install
--with-deps` cannot find the font packages it asks apt for and dies before the
first test.

## How work lands (maintainers included)

Nobody commits straight to `main`, not even the owner. The sequence is always:

1. claim the issue with a short comment ("taking this") so two people do not
   write the same patch;
2. `git checkout -b <type>/<slug>` — `fix/`, `feat/`, `docs/`, `test/`, `chore/`;
3. commit in small steps, **no `CHANGELOG.md` hunk** — the entry is written by the
   maintainer at merge, under `## [Unreleased]`, because one shared block makes
   every open PR conflict with every other;
4. open a PR, wait for the nine CI checks, squash-merge.

`main` is protected for everyone but admins, and the admin bypass exists only so
a release fix is possible — not as a shortcut. A direct push skips the review
that the rest of the project depends on.

Two sessions can share one checkout: check `git status` and
`git branch --show-current` before switching branches, and prefer a separate
`git worktree` for long work.

## Rules that keep the engine honest

- **A step type exists only if a runner exists.** `StepRunnerService` maps every
  type, built in or registered through `config/workless.php` (`steps`) — and
  `TemplateTest` fails when a template references a type with no runner and no
  trigger exemption. Never document a type you did not register. A runner that
  implements `DescribesConfig` also declares the fields its config holds, which is
  what the builder renders; `docs/steps.md` is the reference for them.
- **Triggers are not executed.** `DispatcherJob::TRIGGER_TYPES` (`webhook`,
  `schedule`) are skipped for entry resolution and dependency checks.
- **Runner failures are data, not exceptions.** A runner returns
  `['success' => false, 'error' => '…']`; the dispatcher records it. Throwing
  breaks the run and skips the error port.
- **No cycle, no duplicate edge.** `StepConnectionController` rejects both (422 /
  409); the dispatcher would otherwise loop.
- **Every write can be guarded by `rev`.** `Workflow::revision()` is a sha256 over
  workflow + steps + connections; a mismatch is a 409, never an overwrite.
- **Secrets never enter logs or API responses.** `Integration` exposes decrypted
  config only through its accessor and hides `config_encrypted`; a step gets the
  workspace credentials filled in by `IntegrationResolver` (step config wins).
  Where the line runs for *step* config: a workflow definition — and its versions,
  diff and export — is readable by every workspace member, because they edit the
  graph, so a credential a step writes itself (`api_key`, `bot_token`,
  `webhook_url`, `headers`) is visible to them; that is accepted. Anything that
  leaves the workspace is masked: the audit pack (`audit.html`, `/audit`), the
  signed share link and the run snapshot (`step_results`, `logs`,
  `workflow_version.definition`) go through `App\Support\SecretRedactor`
  (`[redacted]`), held by `AuditSecretsTest`.
- **An execution cites the graph it ran.** `WorkflowSnapshot::pin()` runs at every
  entry point (manual, webhook, schedule, sub-workflow) and mints a version only
  when steps or connections changed. It ignores layout and canonicalises keys,
  because PostgreSQL reorders jsonb objects.
- **Empty graphs are refused.** Deploy and execute answer 422 when a workflow has
  no step; an empty run used to look like a success.
- **The live view is SSE.** `GET /executions/{id}/stream` closes on a terminal
  status or after 120 s; `nginx.conf` disables fastcgi buffering for that path
  only. The executions list streams its active rows the same way.
- **A run walks the live graph, its version is the record.** `DispatcherJob` reads
  `$execution->workflow->steps()` at every step (`:88`, `:173`); an edit that lands
  mid-run reaches the remaining steps, and `replay` is what proves an old definition.
  `restore` is refused while a `pending`, `running` or `paused` execution exists —
  restore deletes every step and `resume_step_id` is `nullOnDelete`, so a paused run
  would restart from the top on a graph it never started with.
- **`retry` and `replay` are not the same thing.** `retry` resumes the live graph
  at the failed step; `replay` materialises the execution's pinned definition
  into a throwaway draft workflow and runs that copy, so the old run can be
  proved again after the workflow was edited. The audit pack
  (`GET /executions/{id}/audit`) is the evidence file, and it never resolves an
  integration credential. `GET /workflows/{id}/versions/{from}/diff/{to}` answers
  the other question: what changed in the definition between two pins.
- **A replay does not re-send.** The senders (`email`, `slack_message`,
  `discord_message`, `telegram_message`, `whatsapp_message`) implement
  `HasOutboundEffect`; the dispatcher records a claim in `effect_claims` **after a
  success**, keyed `namespace:step:pass`. The namespace is
  `executions.effect_scope` — null for a run somebody started (its id is the
  namespace), the source's value for a replay, the calling step's key for a
  `sub_workflow` child (handed over through `InheritsEffectScope`, the
  `WorkspaceAware` contract for effects). A claim means "already done", never
  "already tried": a retry after a failure still sends. Never read the namespace
  from `input_data` — a webhook body writes there.
- **Every outgoing connection judges its target.** `http_request` (with
  `CURLOPT_RESOLVE` pinning), `image` (including the URL the provider returns),
  the `whatsapp_message` bridge, the IMAP host of `mail_list`/`mail_fetch`, the
  `email` SMTP host, `ai`'s `base_url` and the `agent` http transport pass through
  `TargetAddress` / `HttpTargetGuard`. Loopback, private, link-local, CGNAT and
  multicast are refused unless `WORKLESS_HTTP_ALLOW_PRIVATE=true`. A step that
  opens a socket without that check is a hole, not a feature.
- **A step may not outlive its worker.** `StepBudget::fields()` lists the config
  keys whose value must stay under `WORKLESS_STEP_BUDGET` (540 s), enforced at the
  four write surfaces (API, `PATCH` on the effective pair, import,
  `workless:validate`) and again in each runner, because a stored workflow can
  predate the rule.
- **The lockfile targets PHP 8.3.** `composer.json` pins
  `config.platform.php = 8.3.31`; resolving in a newer container produces a
  lockfile the Docker image cannot boot.

## The engine must say when it stops

An engine that only answers when you look at it is a toy. Four mechanisms exist
so that a stopped thing is *visible* — do not add one without the others in mind:

- **A ghost run is reaped.** Nothing else moves an execution back to a terminal
  status when its worker disappears, so `workless:reap` (every 5 min) fails a
  `running` row whose `updated_at` is older than `WORKLESS_REAP_MINUTES` (30 —
  above the step budget, so a slow step is never killed) or a `pending` row older
  than `WORKLESS_REAP_PENDING_MINUTES` (60). Without it the ghost holds a
  `max_concurrent` slot, freezes the version history (restore answers 409 while
  any pending/running exists), pollutes the analytics and never alerts.
- **A storm says so once.** `failure_threshold_count` (≥ 2) +
  `failure_threshold_minutes` arm `workflow.failure_threshold` on the same
  webhook as `execution.failed`, evaluated **on the run that crosses it** (no
  sweep), with the window as its own cooldown (`failure_threshold_alerted_at`).
- **A silent schedule is counted.** `workless:schedule-health` (hourly at :05)
  counts the occurrences a cron owed since `last_run_at`, stores
  `missed_since`/`missed_count`, and with `--notify` sends `schedule.missed`
  (max one per 6 h). `CheckSchedules` clears the measurement when it fires again.
- **A dead scheduler is visible from outside.** `workless:heartbeat` (every
  minute) writes the tick into the cache, `/api/metrics` exposes
  `workless_heartbeat_timestamp`, and the alert (`time() - ts > 300`) lives in
  the scraper — the only place an engine can report its own death from.
  `docs/operations.md` documents the six alerts worth arming.

## Frontend reality

`src/lib/api.ts` attaches the Sanctum bearer token, clears it and redirects on
401, and reads the execution SSE stream with `fetch` (not `EventSource`, so the
token stays in a header). The builder's save is a reconcile (create/update/delete
steps, then diff connections) — keep it that way, it is what makes new nodes
persist.

**A page never renders an empty state for a failed query.** `QueryError` (with
`isError` + `refetch`) comes before the empty branch: "Aucun workflow" and "the
API refused to answer" are two different facts, and a page that shows the first
when the second is true makes people create duplicates.

**The comparison shows both readings.** The two payload panes are context; the
`changes` table under them is the answer (`path`, `kind`, `left`, `right`, one
line per leaf, `truncated` past 50). Never render the panes alone: a 40-key
object with one field changed must not require eyeballing two blobs.

## Known gaps

- The browser suite (17 specs, 40 tests) reaches every page; one spec POSTs a **signed
  webhook** against the real server (raw body, HMAC from Node's crypto, idempotency
  replay) and one ticks the scheduler itself — `php artisan schedule:check` in the same
  SQLite file — because the e2e environment has no scheduler running.
- The `code` step runs in the `sandbox` service — its own container (internal
  network, read-only root, 128 MB / 0.5 CPU / 128 pids, 30 s) — when
  `WORKLESS_SANDBOX_URL` is set, as it is in the compose stack. Without that
  service the step is refused unless `WORKLESS_CODE_STEP_VM_FALLBACK=true`
  accepts the in-worker `node:vm` fallback, which is not a boundary.
- `workless:schedule-health` cannot see a dead *scheduler* — only the heartbeat
  gauge can, and only if the instance scrapes `/api/metrics`.
- Responsive: the shell adapts under `md` (the sidebar becomes a scrollable index
  strip) and `mobile.spec.ts` holds it at 390×844 — the index scrolls to its last
  section, no dashboard page is wider than the screen. The builder is a desk screen:
  its canvas is neither designed nor tested for touch viewports.
- No i18n, on purpose: the client is French-only, the API answers in English.
  Documented in the README; not planned (#200).
