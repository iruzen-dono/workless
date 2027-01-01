# Workless

<img src="docs/cover.png" alt="Workless — a self-hosted workflow engine you can audit" width="100%">

[![CI](https://github.com/iruzen-dono/workless/actions/workflows/ci.yml/badge.svg)](https://github.com/iruzen-dono/workless/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/iruzen-dono/workless?label=release)](https://github.com/iruzen-dono/workless/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![PHP](https://img.shields.io/badge/php-8.3-777bb4.svg)](https://www.php.net/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black.svg)](https://nextjs.org/)

**A self-hosted workflow engine that records every step — not just the last one.**

Most automation tools tell you a run failed. Workless tells you *which* step,
with which input, on which attempt, and then lets you retry from that step
instead of replaying the whole workflow and re-sending the emails that already
went out.

Built as a real engine first: a DAG dispatcher with per-step retry, error
branches, concurrency caps, signed webhooks and an HTTP API of 93 routes. The
visual builder and dashboard are a Next.js app on top of that API.

![Workless engine: client, Laravel API, queue, dispatcher, step runners, PostgreSQL](./docs/engine.svg)

**A recorded run, not a mock-up:** log in, open a workflow, watch a run, read its
execution, then the analytics for the week — taken from the demo workspace
`php artisan workless:demo` creates.

![Workless in use: login, dashboard, workflow list, builder, executions, run detail, analytics](./docs/demo.gif)

---

## Status

Everything below is covered by the test suite, not by a mock-up.

| Area | State | Evidence |
|---|---|---|
| Execution engine (DAG, retry, error port, approvals) | working | `php artisan test` — the suite passes |
| Steps | 22 registered types (21 runners + the `email_send` alias) plus 2 trigger types, never executed | `StepRunnerService::types()` |
| Templates | 8 starter workflows, integrity-checked (no cycle, no orphan, known types) | `TemplateTest` |
| Analytics | computed from real executions (success rate, median duration, per-day series) | `AnalyticsTest` |
| Webhooks | HMAC signature + `Idempotency-Key`, replay-safe | `WebhookTest` |
| Failure alerts | one webhook call per failed run — run, version, step, error; `generic` / Slack / Discord bodies, refused on private targets like any step | `FailureNotificationTest` |
| Failure threshold | `failure_threshold_count` + `failure_threshold_minutes` per workflow: when the run that crosses N failures in the window is recorded, one `workflow.failure_threshold` goes out on the same webhook, then silence until the window slides (one alert per window) | `FailureThresholdTest` |
| Schedule health | `workless:schedule-health` counts the occurrences an active schedule owed since its last run (cron + timezone, 2 min grace), records `missed_since`/`missed_count` and can ring the workflow webhook — a schedule that stopped is otherwise indistinguishable from a schedule that works | `ScheduleHealthTest` |
| Web client | login / register / logout wired to Sanctum, every request carries the token, 401 clears it and returns to the login page | `frontend/e2e` — the login and register **forms** are driven in a browser (wrong password, short password, successful signup), logout and the 401 redirect have their own browser tests, and each page asserts a number it computed against the API's own |
| Contributor path | a fresh clone reaches a green suite with the two commands in `CONTRIBUTING.md` | verified on a clean clone: `composer install`, then `DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test` |

## Scope

A generalist engine, by design: no vertical, no business domain assumed. There is no
hosted service, no dated roadmap and no commercial release track — the project advances
from real use, and orientation gets added progressively, when an actual workflow demands
it.

What it does **not** claim today: a plugin ecosystem. A runner registered in
`config/workless.php` (or through `WORKLESS_STEPS`) executes, appears in the palette and
on the canvas, and — if it implements `DescribesConfig` — gets a real form built from
the fields it declares; without a schema its config is edited as raw JSON. What is
missing is the ecosystem around it: no package format, no discovery, no install
command. And the `code` step: still opt-in, and in the compose stack it runs in a
dedicated `sandbox` container (internal network with no route out, read-only root, no
capabilities, memory/cpu/pids caps) rather than in the worker — on a bare host without that
service it refuses the step unless `WORKLESS_CODE_STEP_VM_FALLBACK=true` accepts the
`node:vm` fallback, which is not a boundary. Tenant
isolation is enforced on the paths a workflow can reach — `sub_workflow` resolves
inside the caller's workspace, `database_query` reads declared datasets rather
than SQL, and a shared audit link is scoped to one run — but it is a model, not a
security boundary: one process, one database role.

## Known limitations

Stated up front so nobody discovers them at 2am:

- **40 browser tests across 17 specs, not a suite.** Playwright drives the login and
  register **forms** for real (wrong password, short password, successful signup), and
  opens every page of the client asserting a number it computed against the API's own
  (workflow count, success rate, pending approvals, failed jobs, the schedule list).
  It also covers the builder — drag a step, save, reload, graph persisted, an axe pass
  and a keyboard-only path — the executions list and its pager, retry from a failed
  step, the comparison of two runs, the run ribbon with its audit document, a step
  type registered outside the built-in list, and a schedule that fires: the e2e
  environment has no scheduler ticking, so that spec runs one `php artisan
  schedule:check` itself against the same database. Logout and the 401 redirect
  have their own browser tests. One flow is still **not** covered in a browser:
  the live SSE refresh. `php artisan serve` is one process on Windows
  (`PHP_CLI_SERVER_WORKERS` does not fork there — measured: two 2 s requests took
  4.2 s), so an open stream would block every other request the test needs to
  send. The stream's contract is held by `ExecutionStreamTest` (snapshot,
  cross-workspace 404, token required) and the page's reaction by
  `executions/[id]/page.test.tsx` (a frame sets the "en direct" badge, the final
  one clears it and the status follows).
- **Live view is SSE, not WebSocket.** The execution detail page subscribes to
  `GET /executions/{id}/stream` (server-sent events over the same PHP process —
  no Reverb, no second service) and closes the connection when the run ends.
  The global lists still refresh on navigation.
- **The `code` step is off by default, and that is deliberate.** Enable it with
  `WORKLESS_CODE_STEP_ENABLED=true` only when you trust every workflow author — a workflow
  author is a member, not an operator. When it is on, the code runs in the compose stack's
  **`sandbox` service**: a Node `vm` behind one HTTP endpoint, in a container on an
  `internal` network (no gateway, no Internet, not postgres or redis), read-only root
  filesystem, `cap_drop: ALL`, `no-new-privileges`, 128 MB / 0.5 CPU / 128 pids, a 256 KB
  body cap and a 30 s timeout. The vm alone is not a security boundary — the container
  around it is. On a host without the sandbox service (no `WORKLESS_SANDBOX_URL`) the
  step is **refused**: accepting the bundled `node:vm` fallback in the worker — which
  shares the container's filesystem and network, where a workflow could read another
  workspace's encrypted credentials — takes an explicit
  `WORKLESS_CODE_STEP_VM_FALLBACK=true`. The compose stack is the supported way to run it.
- **`database_query` reads datasets, not SQL.** The step used to run whatever
  `select` the config carried, wrapped so it could not write — which said nothing
  about *whose* rows, so a member of one workspace could read every tenant's runs.
  It now answers `dataset: executions|workflows|steps`, with the workspace
  injected by the runner. Free SQL still exists for a single-tenant instance
  behind `WORKLESS_DATABASE_RAW_QUERY=true`, and turning it on means every
  workflow author can read every row of every workspace.
- **`http_request` cannot reach the instance's own network.** A workflow author
  is a member, not an operator, so the step refuses loopback, private (RFC1918),
  link-local (`169.254/16`, where the cloud metadata endpoint lives), unique-local
  (`fc00::/7`), CGNAT and `0.0.0.0` targets, including the IPv4-mapped
  (`[::ffff:127.0.0.1]`) and NAT64 spellings that hide one. The addresses are
  checked after DNS resolution — not on the literal host — and the connection is
  then pinned to exactly those addresses, so a resolver that answers twice cannot
  swap in a private one; a name that does not resolve is refused. Redirects are
  never followed. An instance that genuinely needs to call its own LAN sets
  `WORKLESS_HTTP_ALLOW_PRIVATE=true`, and accepts that every workflow author can
  then reach that LAN too.
- **The `code` step needs a `node` binary.** The shipped backend image bundles
  Node, so the step works under `docker compose` and on a local checkout with
  Node 20+ on `PATH`; a custom image built without Node fails the step with
  `sh: node: not found`.
- **Docker Compose is smoke-tested, not stress-tested.** Both images build in CI
  on every push, and the stack was verified end to end once (register → run →
  read the execution) from an empty volume. Nothing exercises it nightly.
- **The client is French-only, and the builder is a desk screen.** Labels,
  validation and server messages are not translated: the UI speaks French, the
  API answers in English (deliberate — a personal tool, not a product with a
  locale budget). On a phone the shell adapts — the sidebar becomes a scrollable
  index strip, and `e2e/mobile.spec.ts` holds the line at 390×844: the index
  scrolls to its last section and no dashboard page is wider than the screen.
  The builder's canvas is neither designed nor tested for touch viewports.

## Quick start (local, tested)

Requires PHP 8.3, Composer, Node 20+, and a database (PostgreSQL for real use;
SQLite is enough to try it).

```bash
git clone https://github.com/iruzen-dono/workless.git
cd workless/backend
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate
php artisan serve --port=8000
```

```bash
cd ../frontend
npm install
npm run dev            # http://localhost:3000
```

Then create an account, a workflow and run it over HTTP — the transcript in
[`docs/api.md`](./docs/api.md) is a real session against this exact setup:

```bash
curl -s -X POST localhost:8000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Demo","email":"demo@workless.test","password":"Password123!","password_confirmation":"Password123!","workspace_name":"Demo"}'

# 201 {"message":"Registration successful.","data":{"token":"1|...","workspace":{"slug":"demo-fpf3"}}}
```

Queue: set `QUEUE_CONNECTION=redis` and run
`php artisan queue:work --queue=high,default,low` in a second terminal (a
manual run is dispatched to the `high` queue — a worker left on its default
`default` queue never picks one up). Or `sync` for a
single-process test. The scheduler needs
`php artisan schedule:work` — cron schedules are evaluated by `schedule:check`
every minute, with no external dependency.

### Docker Compose

```bash
cp .env.example .env
php -r "echo 'APP_KEY=base64:'.base64_encode(random_bytes(32)).PHP_EOL;" >> .env
docker compose up -d          # postgres, redis, migrate, backend, nginx, sandbox, queue-worker, scheduler, frontend
curl -s -o /dev/null -w '%{http_code}\n' localhost:8000/api/auth/me   # 401

# the demo workspace is seeded by `migrate` on first run: three workflows and a
# week of runs, one failure and a pending approval, so the dashboard is not empty
# login demo@workless.test / demo-workless
# rebuild it from scratch (destroys demo data only):
#   docker compose exec backend php artisan workless:demo --fresh
```

**Rebuilding after a code change.** `migrate`, `backend`, `queue-worker` and
`scheduler` share one Dockerfile but **each gets its own image**, so
`docker compose build backend` leaves the other three on the old code — and the
symptom is confusing, because the API has your change while `migrate` still runs
yesterday's commands. Rebuild everything, or `up` with `--build`:

```bash
docker compose build          # all services, no name
docker compose up -d --force-recreate
```

PostgreSQL, Redis, a one-shot `migrate` job, php-fpm behind nginx, a queue
worker, the scheduler, a `sandbox` for the `code` step and the Next.js standalone
server, on ports 8000 (API) and 3000 (UI). `migrate` runs once, seeds the demo workspace, and the three PHP
services wait for it, so a fresh `docker compose up -d` is immediately usable —
no manual migration step and no empty dashboard. Both
images are built on every push in CI.

Releases follow [`docs/RELEASING.md`](docs/RELEASING.md) — a checklist whose every
line has a command that decides, so a tag means "this commit is what the README
describes", not "it seemed fine".

Verified on 2026-11-30 from an empty volume: `migrate` exits 0, register returns
201, a workflow runs through the Redis queue, and the browser logs in against the
containerised frontend with no console error. Re-measured on 2026-12-06: a fresh
`migrate` creates **27 tables**, and `docker compose up` brings all 7 services to
healthy with `/up` answering 200.

## What it does

| Capability | Detail |
|---|---|
| **DAG execution** | Steps run when their `success` predecessors are done; a step can also be wired on the `error` port |
| **Retry that resumes** | `POST /executions/{id}/retry` restarts at the failed step with the input it had (`resume_step_id`); upstream is not replayed |
| **Replay, definition included** | `POST /executions/{id}/replay` runs the graph **as it was** on a copy of that definition, even after the workflow was edited — the run you can prove twice. Effects that already succeeded (`email`, Slack, Discord, Telegram, WhatsApp) are **skipped**, not re-sent |
| **Audit pack** | `GET /executions/{id}/audit` returns one JSON file: the pinned definition, inputs, every step result with its attempts, and the logs. No secret in it. `POST …/audit/share` mints a signed 7-day link that opens it with no account; revoking clears the run's secret, so every link minted for it dies at once |
| **Version history** | Any change that alters the graph pins a version; `GET /workflows/{id}/versions` lists them and `POST …/versions/{n}/restore` puts one back — the restored definition becomes current **as a new version**, so restoring is itself reversible |
| **Compare two runs** | `GET /executions/{id}/compare?with=N` puts two runs of the same workflow side by side per step (status, attempts, duration, output changed) and names the **first step where they diverged** — the "why did this one fail where that one passed" question, answered from data. The payload block carries the two documents **and the leaves that moved** (`path`, `kind`, both values): a 40-key object with one field changed is one line, not two blobs |
| **Per-step retry** | `retry_on_fail`, `max_tries` (1–5), fixed or exponential backoff, `attempt_number` persisted; the backoff is released to the queue (never slept in the worker), worst case 65 s across 5 attempts |
| **Error provenance** | `on_error`: stop / continue / continue on the error port, with `step_id`, `attempts` and the message carried to the handler |
| **Optimistic concurrency** | Every write carries a graph `rev` (sha256 of workflow + steps + connections); a stale tab gets `409` instead of overwriting |
| **Concurrency cap** | `max_concurrent` per workflow: an excess run re-dispatches itself 15 s later — a **new** job with its own counter, not a `release()` that spends the retry budget — and after 1 h without a slot it is marked `failed` with a message that names the limit |
| **Ghost runs** | `workless:reap`, scheduled every 5 min, fails an execution whose worker disappeared: `running` without a heartbeat for `WORKLESS_REAP_MINUTES` (30, above the 540 s step budget so a slow step is never killed) or `pending` for `WORKLESS_REAP_PENDING_MINUTES` (60) or `paused` on an approval past its `expires_at` (`WORKLESS_APPROVAL_TTL_HOURS`, 72). It rings the workflow's failure webhook and frees the slot, the version history and the analytics — none of which the ghost released on its own |
| **Signed webhooks** | `X-Workless-Signature: sha256=…` per trigger, secret encrypted at rest |
| **Approvals** | A run pauses, waits for a human decision, then resumes or fails with the reason. An unanswered request expires after `WORKLESS_APPROVAL_TTL_HOURS` (72): `workless:reap` fails the run and rings the failure webhook |
| **Retention** | `workless:purge-executions` removes finished runs older than `WORKLESS_RETENTION_DAYS`, scheduled daily at 03:15. A **pinned** run is exempt (`POST /executions/{id}/pin`), which is what keeps "this run can be proven later" from being deleted by a cron job |
| **Backup** | `make backup` writes a `pg_dump -Fc` **and the `APP_KEY` it was encrypted with** (`backups/`, gitignored, rotated); `make restore FILE=…` stops the writers, restores with `--clean --if-exists`, migrates and restarts. A dump alone is a trap: credentials restore as unreadable blobs under a different key, so the two files travel together |
| **Scrape** | `docker-compose.ops.yml` runs Prometheus + Alertmanager against the stack's own network, with the six alerts of `docs/operations.md` as code (`ops/prometheus/alerts.yml`). Alertmanager ships without an integration: the alerts are visible and nothing is pushed until you name a webhook |
| **Assistant usage** | every answer stores `tokens_in` / `tokens_out` when its transport reports them, and `GET /api/assistant/messages` totals them per workspace in `meta.usage`; the page shows it beside **Moteur**. `NULL` means "not measured" — an agent CLI reports none — and the total counts only what was measured |
| **Assistant stream** | `POST /api/assistant/messages/stream` returns the same exchange as server-sent events: `delta` chunks while a provider writes, then `done` with the stored exchange. An agent transport answers once, so the deltas never come and the page keeps its waiting bubble |
| **Metrics** | `GET /api/metrics` in Prometheus text format: counts per status, queue depth, whether the code step is enabled. Aggregate only — no names, no payloads. No token needed, so it is throttled per IP (`WORKLESS_METRICS_RATE_LIMIT`, default 60/min). The bucket is per address, not per scraper: several Prometheus instances behind one NAT share it, so either scrape from a single host or raise the limit — otherwise the dashboards start showing 429s |
| **Live execution view** | `GET /executions/{id}/stream` pushes a `snapshot` frame on every status/step/log change and closes on a terminal status; the page shows an "en direct" badge while frames arrive |
| **Roles** | `admin` can delete/archive, rotate webhook secrets, connect integrations, touch the queue **and answer an approval gate**; `member` reads, runs and proposes. Enforced by `role:admin` on those routes — a gate that any member could release would only guard against automation, not against a colleague |
| **Rate limits** | Login 5/min per email+IP, registration 10/h per IP, public webhooks 60/min per token+IP; authenticated API 120/min per user, **and each API key carries its own ceiling** (`rate_limit` at creation, 1–10 000/min, charged to `api-key:{id}`, default `WORKLESS_RATE_API`), work-creating writes (execute/retry/replay/import) 60/min per user, assistant messages 6/min per user (`WORKLESS_ASSISTANT_RATE_LIMIT`) — one message is a whole agent run, not an insert |
| **API keys** | One key per external caller, admin-only to mint: the plaintext is returned **once**, the database keeps only its SHA-256, and revoking is a hard delete. Each key has its own requests-per-minute ceiling, shown next to the effective number in the system section. `POST /keys/{id}/rotate` replaces it in place — same name, ceiling and expiry, old key dead in the same transaction |
| **Multi-tenant** | Workspaces and teams; every path a workflow can reach is scoped — `sub_workflow` by workspace, `database_query` by dataset, a shared audit link by run |
| **Integrations that are used** | A credential stored once per workspace (`POST /integrations/{type}/connect`, encrypted with `APP_KEY`) is read by the step: Slack and Discord webhooks, Telegram bot token, an `smtp` server for email, an `openai`/`anthropic` key for AI steps, or any named credential for HTTP (`"integration": "github"` → `Authorization: Bearer`). Whatever the step sets itself wins |

## Steps

| Type | What it does |
|---|---|
| `webhook`, `schedule` | Triggers — entry points of the graph, never executed as actions |
| `http_request` | Any HTTP call; URL, headers and body accept `{{field}}`; `timeout` is capped by the step budget (`WORKLESS_STEP_BUDGET`, 540 s) |
| `ai` | OpenAI-compatible, Anthropic or local Ollama; a step names its own model and `base_url`, so a proxy or an OpenAI-compatible server works; per-step key or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` |
| `image` | Text to image: a local Stable Diffusion WebUI (`a1111`, no key), `openai`, or any `custom` base URL that speaks the same route; the bytes land on a configured disk and the output carries the relative and absolute path |
| `mail_list`, `mail_fetch` | Read a mailbox over IMAP with the workspace's app password — the same credential that sends mail. `mail_list` returns headers and a bounded excerpt (50 per page, filters on mailbox/sender/subject/since/unread), `mail_fetch` one message by uid with attachments as **metadata only**; the host is judged by the same target rule as `http_request`, and `encryption: none` is only allowed to a private or loopback mailbox |
| `agent` | A whole agent task: `cli` on the worker (`hermes -z`, the agent keeps its tools) or `http` through the bridge; off by default, the prompt travels as one argv entry, the child gets a stripped environment, 120 s default timeout |
| `condition` | 14 operators (`equals`, `contains`, `gte`, `in_array`, `is_empty`, …) |
| `transform` | `json_path`, `concat`, `format`, `upper`, `lower`, `trim`, `prefix_suffix` |
| `loop` | Runs its body once per pass: `max_iterations` (1–50), optional `condition_field`/`condition_operator`/`condition_value` exit; each pass is counted in `execution_step_results.pass` |
| `approval` | Human in the loop |
| `database_query` | Three declared datasets (`executions`, `workflows`, `steps`), read-only, workspace injected by the runner — no SQL to write, so no other tenant's rows to read; 1000-row cap. Raw SQL exists for a single-tenant instance behind `WORKLESS_DATABASE_RAW_QUERY=true` |
| `sub_workflow` | Run another workflow, with a recursion guard (`_workflow_depth`) |
| `file_upload` | Write to a configured disk, no path traversal |
| `code` | JavaScript in the `sandbox` service (Node vm, container with no network route, read-only, capped) — opt-in via `WORKLESS_CODE_STEP_ENABLED` |
| `email`, `slack_message`, `discord_message`, `telegram_message`, `whatsapp_message` | Delivery. Slack/Discord use incoming webhooks — no OAuth, no API key. WhatsApp defaults to the self-hosted bridge (a gateway you run, no Meta account); the Meta Cloud API (official, needs a business number) is `provider: cloud` |
| `delay`, `error_handler` | Pacing — up to 30 s the worker sleeps, above that the run is parked and re-queued for the wake time (max 30 days) — and failure handling |

Templating `{{path.to.field}}` / `{{input}}` works in HTTP calls, email fields,
condition values, loop conditions, AI prompts, messages, SQL bindings and
sub-workflow inputs.

## Templates

`POST /api/templates/{key}` copies a starter workflow into your workspace:

`saas-health-telegram` · `deploy-smoke-test` · `quote-followup` ·
`sonarr-episode` · `ai-triage` · `approval-publish` · `runs-digest` ·
`github-release-discord`

Three more, written for a purpose and importable as files — an uptime probe, a
human-in-the-loop ticket flow and a nightly S3 export — with the credentials each
one needs: [`docs/recipes.md`](./docs/recipes.md).

## API

93 routes under `/api`, Sanctum-protected except `/auth/*` and `/webhook/{token}`.
Full list: `cd backend && php artisan route:list --path=api`.

```
GET    /analytics/summary?days=14
GET    /executions                     GET /executions/{id}
GET    /executions/{id}/stream         (server-sent events, live run)
GET    /executions/{id}/audit          (downloadable audit pack)
POST   /executions/{id}/replay         (re-run the pinned definition)
POST   /executions/{id}/retry          POST /executions/{id}/cancel
GET    /templates                      POST /templates/{key}
POST   /workflows/{id}/execute         GET /workflows/{id}/export
POST   /workflows/{id}/steps           POST /workflows/{id}/step-connections
GET    /approvals/pending              POST /approvals/{id}/respond
GET    /queue/stats                    GET /queue/failed
```

A real run, trimmed (`docs/api.md` has the full session):

```
POST /workflows/2/execute   → 201 {"data":{"status":"pending","id":1}}
GET  /executions/1          → status: completed | duration_ms: 706
                              Dire bonjour | completed | {"result":"hello from workless"}
```

## Documentation

| File | Content |
|---|---|
| [`docs/architecture.md`](./docs/architecture.md) | Engine internals: dispatch loop, states, revision, retry, error port |
| [`docs/api.md`](./docs/api.md) | Verified API session, endpoint by endpoint |
| [`docs/operations.md`](./docs/operations.md) | What to scrape, the six alerts and what each one means, the two commands that repair |
| [`docs/steps.md`](./docs/steps.md) | Every step type: config keys, defaults, returns, failures, and how to add one |
| [`docs/agent-integration.md`](./docs/agent-integration.md) | Calling an agent (Hermes first): transports, what the step guarantees, how to add a second agent |
| [`docs/desktop.md`](./docs/desktop.md) | The desktop client (Tauri 2 + Rust shell + React webview): stack, native pieces, dev, layout, updates |
| [`docs/design.md`](./docs/design.md) | The web design system (« Noir »): palette with measured contrast, type, components, per-surface rules |
| [`docs/recipes.md`](./docs/recipes.md) | Three importable workflows (uptime probe, human gate, nightly export) with the credentials each expects |
| [`docs/deploy.md`](./docs/deploy.md) | Single-node deployment: what you need, the domain knobs (FRONTEND_URL, NEXT_PUBLIC_*), TLS, upgrades, backups, what it is not |
| [`WORKLESS.md`](./WORKLESS.md) | The full specification: data model, step catalogue, roadmap |
| [`AGENTS.md`](./AGENTS.md) | Context file for coding agents working on this repo |

## CLI

Ten `workless:*` commands (plus `schedule:check` for the cron loop), and exit codes that mean
something — that is what makes them usable in a pipeline rather than a convenience wrapper
around the API.

| Command | What it does |
|---|---|
| `workless:types [--json]` | the step types this instance can execute, and which of them are registered by configuration |
| `workless:run {workflow} [--input=json\|@file] [--workspace=] [--priority=] [--wait] [--json]` | start an execution; with `--wait` it follows the run and exits **0** only if it completed, **1** if it failed, **2** if it could not start |
| `workless:logs {execution} [--json]` | the step results of a run: status, attempts, duration, error |
| `workless:audit-conditions [--json]` | conditions saved before 0.4.0: their false branch is stored as a success edge and has to be re-saved |
| `workless:validate {file}` | check an exported workflow — known types, connection indices that exist, no cycle — without touching the database |
| `workless:demo [--fresh] [--email=] [--password=…]` | create (or rebuild) the demo workspace: three workflows, a week of runs, one failure and a pending approval |
| `workless:purge-executions` | retention: finished runs older than `WORKLESS_RETENTION_DAYS`, and Assistant messages past theirs; scheduled daily at 03:15 |
| `workless:reap [--minutes=] [--pending-minutes=] [--dry-run]` | fail an execution whose worker disappeared: `running` past `WORKLESS_REAP_MINUTES` (30), `pending` past `WORKLESS_REAP_PENDING_MINUTES` (60), or `paused` on an approval past its deadline; rings the failure webhook; scheduled every 5 min |
| `workless:schedule-health [--notify] [--dry-run]` | report active schedules that stopped firing: count the occurrences the cron owed since the last run, store `missed_since` / `missed_count`, and with `--notify` ring the workflow webhook (one alert per 6 h); scheduled hourly at :05 |
| `workless:heartbeat [--show]` | record (or show) the scheduler tick `/api/metrics` exposes as `workless_heartbeat_timestamp`; scheduled every minute — the alert lives in the scraper |

```bash
php artisan workless:validate ./workflow.json
php artisan workless:run nightly-report --workspace=ops --input=@payload.json --wait
php artisan workless:logs 1284
```

`--wait` needs a worker consuming the queue, or `QUEUE_CONNECTION=sync`.

## Assistant

`/dashboard/assistant` is a page where you talk to an agent with **this workspace in
front of it**: the prompt carries the workspace name, its workflows (id, status, step
count) and the last five executions with their error, so "why did the nightly run fail"
is answerable without pasting anything. The conversation is stored per workspace and per
user, and the next question carries the previous turns.

**It can act.** When you ask for something to change, the agent ends its answer with one
structured block; Workless parses it, checks the workspace, executes it, and shows the
real outcome as its own card in the conversation — the execution id, or the reason it was
refused. Three actions: `run_workflow`, `cancel_execution`, `set_workflow_status`. The
list is closed, the ids are resolved **inside the current workspace**, and the example in
the prompt uses id `0` so a model that parrots its instructions cannot start anything.

Enabling it takes the agent step's switch plus its own:

```bash
WORKLESS_AGENT_ENABLED=true
WORKLESS_ASSISTANT_ENABLED=true
WORKLESS_AGENT_BINARY=hermes      # or "php wrapper.php", or the http transport
WORKLESS_ASSISTANT_ACTIONS=true   # false for a read-only assistant
```

It shares `AgentClient` with the `agent` step — same transports, same stripped
environment, same timeout — because two copies of that logic would drift on the part that
matters (the environment the agent inherits).

### Running the Assistant from Docker

The default image has no `hermes` binary, so the CLI transport cannot work there. Run the
bridge on the host, where Hermes is installed, and point the container at it:

```bash
# on the host
node backend/scripts/hermes-bridge.mjs --port 8645
```

```bash
# in the .env of the stack
WORKLESS_AGENT_ENABLED=true
WORKLESS_ASSISTANT_ENABLED=true
WORKLESS_AGENT_PROVIDER=openai-compatible
WORKLESS_AGENT_BASE_URL=http://host.docker.internal:8645/v1
```

`docker-compose.yml` already maps `host.docker.internal` for Linux, and the bridge only
needs Node — no dependency. It answers `/v1/chat/completions` by running
`hermes -z <prompt>`, one agent at a time, with the same guarantees as the PHP side: the
prompt as an argv entry, a stripped environment, a timeout that kills. `hermes proxy` is
the other option, but it forwards to OAuth upstreams (Nous, xAI) and does chat only.

`BRIDGE_TOKEN=…` requires a bearer token on every call; without it, anyone who can reach
the port can run your agent.

**Choosing the engine.** The instance's `WORKLESS_AGENT_*` is only the default. An admin
opens **Moteur** on the Assistant page and picks, per workspace:

- `env` — the instance's own configuration, what the paragraphs above describe;
- `agent` — Hermes or Claude Code CLI, or an HTTP bridge, with its own binary, URL and token;
- `api` — a provider key, encrypted at rest and write-only: Claude, GPT, Gemini, or any
  OpenAI-compatible endpoint (give it a base URL and a model name).

A workspace that stores a provider key answers **without** `WORKLESS_AGENT_ENABLED`: the
two switches cover two different things — a workflow starting an agent, versus a person
reading an answer. Two rules make the key behave:

- an empty key field keeps the stored key, but **only on the same provider** — a key
  pasted for one vendor must not travel to another vendor's endpoint because the select
  moved;
- saving a backend **clears the other one**, so a key you stopped using stops existing.
  The response lists what it dropped in `cleared`.

## Contributing

Bug reports with a failing test are the most useful thing you can send. See
[`CONTRIBUTING.md`](./CONTRIBUTING.md) and [`SECURITY.md`](./SECURITY.md), and
the [Code of Conduct](./CODE_OF_CONDUCT.md).

If you have Docker, the whole loop is four commands:

```bash
make up        # the whole stack: postgres, redis, migrate, backend, nginx, sandbox, queue-worker, scheduler, frontend
make demo      # a workspace with a week of runs and a pending approval
make test      # backend suite + frontend types and lint
make fmt       # Pint, the same formatter the backend job checks
```

Without Docker, the local path is in `CONTRIBUTING.md`; PHP 8.3, Composer and
Node 20+ are the only requirements.

## License

MIT — see [`LICENSE`](./LICENSE).
