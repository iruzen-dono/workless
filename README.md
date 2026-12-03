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
branches, concurrency caps, signed webhooks and an HTTP API of 58 routes. The
visual builder and dashboard are a Next.js app on top of that API.

![Workless engine: client, Laravel API, queue, dispatcher, step runners, PostgreSQL](./docs/engine.svg)

**A recorded run, not a mock-up:** log in, open a workflow, watch a run, read its
execution, then the analytics for the week — taken from the demo workspace
`php artisan workless:demo` creates.

![Workless in use: workflow list, builder, execution detail, analytics](./docs/demo.gif)

---

## Status

Everything below is covered by the test suite, not by a mock-up.

| Area | State | Evidence |
|---|---|---|
| Execution engine (DAG, retry, error port, approvals) | working | `php artisan test` — the suite passes |
| Steps | 17 registered types (16 runners + the `email_send` alias) plus 2 trigger types, never executed | `StepRunnerService::types()` |
| Templates | 8 starter workflows, integrity-checked (no cycle, no orphan, known types) | `TemplateTest` |
| Analytics | computed from real executions (success rate, median duration, per-day series) | `AnalyticsTest` |
| Webhooks | HMAC signature + `Idempotency-Key`, replay-safe | `WebhookTest` |
| Web client | login / register / logout wired to Sanctum, every request carries the token, 401 clears it and returns to the login page | `frontend/e2e` (Playwright) + hand checks |
| Contributor path | a fresh clone reaches a green suite with the two commands in `CONTRIBUTING.md` | verified on a clean clone: `composer install`, then `DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test` |

## Known limitations

Stated up front so nobody discovers them at 2am:

- **One browser test, not a suite.** Playwright covers login → builder → drag a
  step → save → reload → graph persisted. The rest of the client is still checked
  by `tsc`, `build` and hand.
- **Live view is SSE, not WebSocket.** The execution detail page subscribes to
  `GET /executions/{id}/stream` (server-sent events over the same PHP process —
  no Reverb, no second service) and closes the connection when the run ends.
  The global lists still refresh on navigation.
- **The `code` step is off by default, and that is deliberate.** It runs user
  JavaScript in a `node:vm` context — which Node's own documentation calls a
  module-loading context, *not* a security boundary — inside a process that
  shares the container's filesystem and network. On an instance with more than
  one workspace, that means a workflow could read another workspace's encrypted
  credentials. Enable it with `WORKLESS_CODE_STEP_ENABLED=true` only when you
  trust every workflow author. A real sandbox (one container per execution) is
  the intended next step.
- **The `code` step needs a `node` binary.** The shipped backend image bundles
  Node, so the step works under `docker compose` and on a local checkout with
  Node 20+ on `PATH`; a custom image built without Node fails the step with
  `sh: node: not found`.
- **Docker Compose is smoke-tested, not stress-tested.** Both images build in CI
  on every push, and the stack was verified end to end once (register → run →
  read the execution) from an empty volume. Nothing exercises it nightly.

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

Queue: set `QUEUE_CONNECTION=redis` and run `php artisan queue:work` in a second
terminal (or `sync` for a single-process test). The scheduler needs
`php artisan schedule:work` — cron schedules are evaluated by `schedule:check`
every minute, with no external dependency.

### Docker Compose

```bash
cp .env.example .env
php -r "echo 'APP_KEY=base64:'.base64_encode(random_bytes(32)).PHP_EOL;" >> .env
docker compose up -d          # db, redis, migrate, api, queue, scheduler, ui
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
worker, the scheduler and the Next.js standalone server, on ports 8000 (API) and
3000 (UI). `migrate` runs once, seeds the demo workspace, and the three PHP
services wait for it, so a fresh `docker compose up -d` is immediately usable —
no manual migration step and no empty dashboard. Both
images are built on every push in CI.

Releases follow [`docs/RELEASING.md`](docs/RELEASING.md) — a checklist whose every
line has a command that decides, so a tag means "this commit is what the README
describes", not "it seemed fine".

Verified on 2026-11-30 from an empty volume: `migrate` exits 0, 26 tables in
PostgreSQL, register returns 201, a workflow runs through the Redis queue, and
the browser logs in against the containerised frontend with no console error.

## What it does

| Capability | Detail |
|---|---|
| **DAG execution** | Steps run when their `success` predecessors are done; a step can also be wired on the `error` port |
| **Retry that resumes** | `POST /executions/{id}/retry` restarts at the failed step with the input it had (`resume_step_id`); upstream is not replayed |
| **Replay, definition included** | `POST /executions/{id}/replay` runs the graph **as it was** on a copy of that definition, even after the workflow was edited — the run you can prove twice |
| **Audit pack** | `GET /executions/{id}/audit` returns one JSON file: the pinned definition, inputs, every step result with its attempts, and the logs. No secret in it |
| **Compare two runs** | `GET /executions/{id}/compare?with=N` puts two runs of the same workflow side by side per step (status, attempts, duration, output changed) and names the **first step where they diverged** — the "why did this one fail where that one passed" question, answered from data |
| **Per-step retry** | `retry_on_fail`, `max_tries` (1–5), fixed or exponential backoff, `attempt_number` persisted; the backoff is released to the queue (never slept in the worker), worst case 65 s across 5 attempts |
| **Error provenance** | `on_error`: stop / continue / continue on the error port, with `step_id`, `attempts` and the message carried to the handler |
| **Optimistic concurrency** | Every write carries a graph `rev` (sha256 of workflow + steps + connections); a stale tab gets `409` instead of overwriting |
| **Concurrency cap** | `max_concurrent` per workflow; excess runs are released back to the queue, never run in parallel |
| **Signed webhooks** | `X-Workless-Signature: sha256=…` per trigger, secret encrypted at rest |
| **Approvals** | A run pauses, waits for a human decision, then resumes or fails with the reason |
| **Retention** | `workless:purge-executions` removes finished runs older than `WORKLESS_RETENTION_DAYS`, scheduled daily at 03:15 |
| **Metrics** | `GET /api/metrics` in Prometheus text format: counts per status, queue depth, whether the code step is enabled. Aggregate only — no names, no payloads |
| **Live execution view** | `GET /executions/{id}/stream` pushes a `snapshot` frame on every status/step/log change and closes on a terminal status; the page shows an "en direct" badge while frames arrive |
| **Roles** | `admin` can delete/archive, rotate webhook secrets, connect integrations and touch the queue; `member` reads and runs. Enforced by `role:admin` on those routes |
| **Rate limits** | Login 5/min per email+IP, registration 10/h per IP, public webhooks 60/min per token+IP; authenticated API 120/min per user, work-creating writes (execute/retry/replay/import) 60/min per user |
| **Multi-tenant** | Workspaces and teams; every query is scoped to the caller's workspace |
| **Integrations that are used** | A credential stored once per workspace (`POST /integrations/{type}/connect`, encrypted with `APP_KEY`) is read by the step: Slack and Discord webhooks, Telegram bot token, an `smtp` server for email, an `openai`/`anthropic` key for AI steps, or any named credential for HTTP (`"integration": "github"` → `Authorization: Bearer`). Whatever the step sets itself wins |

## Steps

| Type | What it does |
|---|---|
| `webhook`, `schedule` | Triggers — entry points of the graph, never executed as actions |
| `http_request` | Any HTTP call; URL, headers and body accept `{{field}}` |
| `ai` | OpenAI-compatible, Anthropic or local Ollama; per-step key or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` |
| `condition` | 14 operators (`equals`, `contains`, `gte`, `in_array`, `is_empty`, …) |
| `transform` | `json_path`, `concat`, `format`, `upper`, `lower` |
| `loop` | Runs its body once per pass: `max_iterations` (1–50), optional `condition_field`/`condition_operator`/`condition_value` exit; each pass is counted in `execution_step_results.pass` |
| `approval` | Human in the loop |
| `database_query` | Single `SELECT`/`WITH` statement, DML and stacked queries refused before reaching the DB, 1000-row cap |
| `sub_workflow` | Run another workflow, with a recursion guard (`_workflow_depth`) |
| `file_upload` | Write to a configured disk, no path traversal |
| `code` | JavaScript in a `node:vm` sandbox with a timeout |
| `email`, `slack_message`, `discord_message`, `telegram_message` | Delivery. Slack/Discord use incoming webhooks — no OAuth, no API key |
| `delay`, `error_handler` | Pacing and failure handling |

Templating `{{path.to.field}}` / `{{input}}` works in HTTP calls, email fields,
condition values, loop conditions, AI prompts, messages, SQL bindings and
sub-workflow inputs.

## Templates

`POST /api/templates/{key}` copies a starter workflow into your workspace:

`slack-notify` · `ai-triage` · `daily-report` · `http-health-check` ·
`ai-email-summary` · `sql-digest` · `approval-publish` · `loop-batch`

Three more, written for a purpose and importable as files — an uptime probe, a
human-in-the-loop ticket flow and a nightly S3 export — with the credentials each
one needs: [`docs/recipes.md`](./docs/recipes.md).

## API

58 routes under `/api`, Sanctum-protected except `/auth/*` and `/webhook/{token}`.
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
| [`WORKLESS.md`](./WORKLESS.md) | The full specification: data model, step catalogue, roadmap |
| [`AGENTS.md`](./AGENTS.md) | Context file for coding agents working on this repo |

## Contributing

Bug reports with a failing test are the most useful thing you can send. See
[`CONTRIBUTING.md`](./CONTRIBUTING.md) and [`SECURITY.md`](./SECURITY.md), and
the [Code of Conduct](./CODE_OF_CONDUCT.md).

If you have Docker, the whole loop is four commands:

```bash
make up        # db, redis, migrate, api, queue, scheduler, ui
make demo      # a workspace with a week of runs and a pending approval
make test      # backend suite + frontend types and lint
make fmt       # Pint, the same formatter the backend job checks
```

Without Docker, the local path is in `CONTRIBUTING.md`; PHP 8.3, Composer and
Node 20+ are the only requirements.

## License

MIT — see [`LICENSE`](./LICENSE).
