# Workless — Agent Guide

Context file for coding agents working in this repository. Every statement here
is checkable in the tree; when something changes, change this file in the same
commit.

## Layout

```
backend/                Laravel 13 API, owns the graph and runs it
  app/Http/Controllers/Api/   one controller per resource (17 files)
  app/Http/Middleware/        SetCurrentWorkspace, EnsureRole (role:admin)
  app/Jobs/DispatcherJob.php  the dispatch loop
  app/Models/                 18 Eloquent models
  app/Services/StepRunner/    one runner per step type + StepRunnerService
  app/Services/Integrations/  IntegrationResolver (workspace credentials → step config)
  app/Services/WorkflowSnapshot.php  pins the definition an execution runs
  app/Console/Commands/       CheckSchedules, PurgeExecutions, SeedDemo, RunCommand,
                              TypesCommand, LogsCommand, AuditConditionsCommand, ValidateCommand
  config/templates.php        the 8 starter workflows
  database/migrations/        42 migrations
  routes/api.php              69 routes under /api
  tests/Feature, tests/Unit   PHPUnit; the source of truth for behaviour
frontend/               Next.js 16 App Router client (React Flow canvas)
  src/lib/api.ts              typed client: bearer token, 401 handling, SSE reader
  src/store/workflowStore.ts  Zustand canvas store
  src/app/dashboard/          pages: workflows (canvas builder), executions, analytics, queue,
                              schedules, approvals, integrations, assistant
  e2e/                        Playwright suite: 11 specs, 24 tests
docs/                   architecture.md, api.md, design.md, steps.md, recipes.md, RELEASING.md,
                        demo.gif, cover.png, engine.svg
WORKLESS.md             the full specification
```

## Commands

```bash
# backend
cd backend
php artisan test                                  # the suite
./vendor/bin/pint                                 # format; CI runs pint --test
php artisan route:list --path=api                 # 69 routes
php artisan workless:demo                         # demo workspace + run history

# tests against SQLite instead of PostgreSQL
DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test

# frontend
cd frontend
npm run lint        # ESLint: errors fail CI
npx tsc --noEmit
npm run build       # must keep output: "standalone" for the Docker image
npm run test:e2e    # serves the standalone build on :3100, no dev server needed
```

With Docker: `make up`, `make test`, `make fmt`, `make demo`.

CI (`.github/workflows/ci.yml`) has six jobs: backend (PostgreSQL service, Pint
then PHPUnit), frontend (lint, types, build), e2e (Playwright against a real
backend), docker (builds both images), `analyse` (CodeQL for
JavaScript/TypeScript — PHP is not a CodeQL language, so the job says so), and
`analyse (PHP)` (PHPStan + Larastan, level 5, with a baseline that may only
shrink).

## How work lands (maintainers included)

Nobody commits straight to `main`, not even the owner. The sequence is always:

1. claim the issue with a short comment ("taking this") so two people do not
   write the same patch;
2. `git checkout -b <type>/<slug>` — `fix/`, `feat/`, `docs/`, `test/`, `chore/`;
3. commit in small steps, **no `CHANGELOG.md` hunk** — the entry is written by the
   maintainer at merge, under `## [Unreleased]`, because one shared block makes
   every open PR conflict with every other;
4. open a PR, wait for the six CI jobs, squash-merge.

`main` is protected for everyone but admins, and the admin bypass exists only so
a release fix is possible — not as a shortcut. A direct push skips the review
that the rest of the project depends on.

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
- **An execution cites the graph it ran.** `WorkflowSnapshot::pin()` runs at every
  entry point (manual, webhook, schedule, sub-workflow) and mints a version only
  when steps or connections changed. It ignores layout and canonicalises keys,
  because PostgreSQL reorders jsonb objects.
- **Empty graphs are refused.** Deploy and execute answer 422 when a workflow has
  no step; an empty run used to look like a success.
- **The live view is SSE.** `GET /executions/{id}/stream` closes on a terminal
  status or after 120 s; `nginx.conf` disables fastcgi buffering for that path
  only. The executions list streams its active rows the same way.
- **`retry` and `replay` are not the same thing.** `retry` resumes the live graph
  at the failed step; `replay` materialises the execution's pinned definition
  into a throwaway draft workflow and runs that copy, so the old run can be
  proved again after the workflow was edited. The audit pack
  (`GET /executions/{id}/audit`) is the evidence file, and it never resolves an
  integration credential.
- **The lockfile targets PHP 8.3.** `composer.json` pins
  `config.platform.php = 8.3.31`; resolving in a newer container produces a
  lockfile the Docker image cannot boot.

## Frontend reality

`src/lib/api.ts` attaches the Sanctum bearer token, clears it and redirects on
401, and reads the execution SSE stream with `fetch` (not `EventSource`, so the
token stays in a header). The builder's save is a reconcile (create/update/delete
steps, then diff connections) — keep it that way, it is what makes new nodes
persist.

## Known gaps

- The browser suite (11 specs, 24 tests) reaches every page, but no spec fires a
  signed webhook or a schedule end to end — those are covered at the PHPUnit level.
- The `code` step runs in a `node:vm` sandbox, not a container.
- No responsive layout is specified or tested: the client is built for a desktop
  window, and the suite runs at one viewport.
- No i18n: the client is French, the API messages are English.
