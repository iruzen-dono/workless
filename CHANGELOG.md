# Changelog

Newest first. Work in progress goes under `## [Unreleased]`; when a release is
tagged, that section is renamed to `## [x.y.z] - YYYY-MM-DD` and a fresh
`[Unreleased]` is opened above it. Release notes are written from this file.

## [Unreleased]

### Added
- The frontend has a unit test runner: Vitest + React Testing Library
  (`npm test`, `npm run test:watch`), wired into CI next to `lint` and `tsc`.
  Three regressions are covered for real, no snapshots: every execution status
  the API can return has a badge class, the JSON block pretty-prints an object
  and renders `{}` for `null`, and `StepConfigPanel` renders the right fields for
  two different step types (#14).
- **Version history, and going back to it.** `GET /workflows/{id}/versions` lists
  the pinned definitions newest first with what each one contains, how many
  executions cite it, and which one is the live graph; `GET .../versions/{id}`
  returns the snapshot; `POST .../versions/{id}/restore` rebuilds the live graph
  from a past definition. Restoring never rewrites history: it pins the old
  definition again as a **new** version, so "v7 is v3 again" stays visible. It is
  refused with **409** while an execution is running, because a run walks the
  live steps and swapping them mid-flight would leave it half-old with no record
  of which. The workflow page now has a "Historique" action.
- Three importable recipes under `docs/recipes/`: an hourly uptime probe, a
  human-in-the-loop ticket flow and a nightly S3 export, each documented with the
  credentials it needs in `docs/recipes.md`. `RecipeTest` imports every file and
  asserts the graph it creates, so a recipe cannot rot (#9).

### Fixed
- `docs/api.md` carries the full route index now (58 routes, method and path) and
  `DocumentationTest` fails, naming each missing route, when one is added without
  documenting it. The README had drifted to "55 routes" while the router served
  58 (#15).
- The builder's keyboard shortcuts were wired but invisible and untested: the
  Save button now advertises `Ctrl+S` in its title, and an end-to-end test
  asserts that `Delete` removes the selected node and `Ctrl+Z` restores it (#13).

## [0.3.0] - 2026-12-02

### Changed
- **The `code` step is now opt-in.** It runs user JavaScript in a `node:vm`
  context, which Node's own docs describe as a module-loading context and not a
  security boundary, inside a process that shares the container's filesystem and
  network. On a multi-workspace instance a workflow could therefore read another
  workspace's encrypted credentials. `WORKLESS_CODE_STEP_ENABLED=true` turns it
  back on, and the error message says why. A real sandbox is the next step.
- `docker compose up` seeds the demo workspace as soon as the schema exists, so
  the first load is a populated dashboard instead of an empty screen.

### Added
- `GET /executions/{id}/compare?with=N` compares two runs of the same workflow
  step by step (status, attempts, duration, whether the payload changed) and
  names the **first step where the two runs diverged**. The execution detail page
  has a "Comparer" action; by default it compares against the last successful
  run. Outputs are compared on canonical JSON because Postgres reorders jsonb
  keys.
- `GET /api/metrics`: Prometheus text format with counts per status, queue
  depth, schedule activity and whether the code step is enabled. Aggregate only
  — no workspace names, no workflow names, no payloads. `WORKLESS_METRICS_ENABLED=false`
  disables it.
- `.github/dependabot.yml` opens small weekly PRs for npm, Composer and GitHub
  Actions — minor and patch grouped, majors on their own — instead of one
  hand-audited dependency bump before a release, and CI runs on each one (#17).
- `php artisan workless:demo` now seeds the rows the graphs implied: a daily
  `Schedule` on "Rapport du matin", a `WebhookTrigger` on "Triage des demandes"
  and a Slack `Integration`. The schedules, integrations and webhook panel were
  empty on a fresh install although the seeded graphs opened on a trigger node;
  `DemoSeedTest` asserts all three (#35).
- `docs/audit.schema.json` publishes the `workless.execution.audit/v1` pack as a
  JSON Schema, and `AuditSchemaTest` validates a real pack against it. A tool can
  now parse the audit export without reverse-engineering it, and bumping the
  `schema` string without publishing a new file fails the suite (#16).

### Fixed
- The executions list paginated in the API but not in the UI: it showed the real
  total and rendered only the first page, so runs past the twentieth were
  unreachable. Prev/next follow `current_page`/`last_page`, keep the active
  filter, and reset to page 1 when the filter changes (#21).
- `per_page` was accepted unbounded on five endpoints: `?per_page=1000000` asked
  the database for every row. A shared `perPage()` helper clamps it to 1-100 and
  falls back to the default on 0 or negative values (#23).
- `code` steps never worked under Docker: the backend image shipped no `node`,
  so every sandbox run failed with `sh: node: not found`. The runtime image now
  bundles Node and CI smoke-tests the binary so it cannot regress (#26).
- 50 of 53 API routes had no rate limit: only login, register and the public
  webhook were throttled, so an authenticated client could loop `execute` and
  grow the queue without bound. Every authenticated route is now throttled
  (120/min per user) and the four work-creating writes are capped at 60/min
  (#31).
- The SMTP integration was saved by the UI under `email_smtp` but read by the
  resolver under `smtp`, so a connected SMTP server was silently ignored. The
  UI now uses `smtp`, existing `email_smtp` rows are migrated, and the
  integrations list exposes `used_by_step_types` so an orphan type is visible (#28).
- A schedule with an unparseable `cron_expression` or an unknown `timezone` was
  accepted and listed as active, then failed silently on every tick. Both are
  now validated at write time (422), and `schedule:check` records the error on
  the schedule and exits non-zero instead of swallowing it (#27).
- A step with an unknown `step_type` was accepted and stored, then failed the
  whole run mid-flight with `No runner registered for step type: ...` — after
  earlier steps had already run. `step_type` is now validated against the
  runner registry (plus the two trigger types) at create, update and import,
  and an import with an unknown type is rejected atomically (#12).
- The page was declared `lang="en"` while the whole interface is in French, so
  a screen reader read every label with English phonetics; it is `fr` now. The
  schedule, workflow and integration dialogs also had `<label>` elements with
  no matching `id`, leaving eight inputs without an accessible name. Each label
  is now bound to its control, and an axe Playwright test on `/login`,
  `/dashboard/schedules` and `/dashboard/integrations` guards both (#33).
- The docs contradicted themselves: `docs/api.md` said 50 routes while the
  README said 53 and the app serves 55, and the README quoted a test count that
  no longer matched a fresh run. The route count is stated once (55) and checked
  by `DocumentationTest`; the volatile test counts are gone rather than drifting
  (#34).
- Connecting an integration validated nothing: any non-empty JSON object was
  accepted, encrypted and listed as connected, then failed at run time. The
  `connect` endpoint now validates the per-type schema for the types it knows
  (required keys, no unknown keys, values must be scalar) and stores any other
  name as a free-form named credential — the shape `http_request` already
  resolves — which the integrations list flags as unused via
  `used_by_step_types` (#29).
- Per-step retry backoff used `usleep()` inside the queue worker, pinning one
  worker for up to 65 s per failing step. The backoff now releases the job to
  the queue with the attempt counter persisted, so the worker stays free
  between attempts; the sync queue (the repo's default) sleeps instead of
  releasing into the void, the resume cursor lives in its own `resume_step_id`
  column instead of the run's `input_data`, and the job budget is derived from
  the graph, with a `failed()` that cannot leave a run `running` for ever (#30).

### Changed
- Pagination defaults to **20 rows on every endpoint**. Four of them used to
  return 15; one page size is the simpler contract, and those defaults were
  arbitrary (#23).
- Added indexes on the foreign-key and status columns the list and detail
  queries filter and sort by (`workflows.workspace_id`; `executions.workflow_id`,
  `status` and `(workflow_id, created_at)`; `steps.workflow_id`;
  `execution_step_results` and `execution_logs` `execution_id`), so those
  queries use index scans instead of sequential scans (#19).

## [0.2.0] - 2026-12-01

Audit and replay. Full notes: <https://github.com/iruzen-dono/workless/releases/tag/v0.2.0>

### Added
- `GET /executions/{id}/audit`: one file per run (pinned definition, inputs,
  step results with attempts, logs), with no integration credential in it.
- `POST /executions/{id}/replay`: re-runs the definition the execution used,
  even after the workflow was edited. `retry` resumes the live graph at the
  failed step — they answer different questions.
- The executions list streams its active rows over SSE, so a run started from
  the builder stops reading `pending` without a reload.
- Healthchecks on backend, nginx and frontend; a one-shot `migrate` service.

### Changed
- `docs/cover.png` opens the README; repo description and topics describe the
  audit angle rather than a feature list.
- `main` is protected: four CI jobs must be green, no force push.

## 2026-11-30

### Added
- Workspace roles are enforced: `EnsureRole` (`role:admin`) guards workflow
  deletion/archival, deploy, integration credentials, webhook rotation and queue
  actions. Members keep read + run; a member hitting an admin route gets 403.
- Rate limiting on the anonymous surface: login (5/min per email + IP),
  registration (10/h per IP) and public webhooks (60/min per token + IP).

### Fixed
- The Schedules page and the "Importer" flow still used raw `fetch`, so they sent
  no token: schedules returned 401 and an import created an empty workflow. Both
  go through the authenticated client now.

### Security (PHP)
- `composer audit` reported **42 advisories across 10 packages** —
  `league/commonmark` (12), `guzzlehttp/guzzle` (9), `symfony/http-foundation`
  (6), `laravel/framework` (4), `symfony/routing`, `mailer`, `http-kernel`,
  `guzzlehttp/psr7`, `symfony/mime`, `league/flysystem`. Nothing had ever checked
  this side: the local `composer` shim is broken, so only the npm tree was
  audited. `composer update --with-all-dependencies` takes the tree to
  **0 advisories** (Laravel 13.45.0).
- `config.platform.php` is now pinned to `8.3.31`. The update first ran in a
  PHP 8.4 container and produced a lockfile that refused to boot on the PHP the
  Docker image ships (`Your Composer dependencies require >= 8.4.1`); the pin
  keeps resolution on the version we actually deploy.

### Added (audit & replay)
- `GET /executions/{id}/audit` downloads the proof of a run as one file: schema
  `workless.execution.audit/v1`, the pinned definition, the inputs, every step
  result with its attempts, and the logs. No integration credential is ever
  resolved into it.
- `POST /executions/{id}/replay` re-runs an execution **with the definition it
  used**. `retry` resumes the live graph from the failed step; `replay` proves
  the old run again even after the workflow was edited. The engine executes live
  steps, so the pinned definition is materialised into a throwaway draft workflow
  in the same workspace and the new run executes that copy.
- The execution page gains both: a "Pack d'audit" download and a "Rejeu à
  l'identique" action next to the existing retry.
- The executions list now streams the runs that are still active, so a run
  started from the builder stops reading `pending` without a reload.

### Contributor onboarding
- The `Makefile` was written for one developer's machine: it killed `node.exe`
  with a Windows `taskkill`, started host servers next to the containers, and its
  `test` target only ran the backend. Rewritten around Docker (`up`, `down`,
  `logs`, `migrate`, `demo`, `test`, `test-backend`, `test-frontend`, `e2e`,
  `fmt`, `fmt-check`), no platform-specific command left.
- `composer setup` installed `vite` and built a Laravel skeleton in `backend/`;
  `composer dev` ran `pail`, `vite` and `queue:listen` — none of which is this
  project. Both now do what they say, and `composer demo` seeds the demo data.
  `composer.json` no longer calls itself `laravel/laravel`.
- **Pint is now enforced**: `backend/pint.json` (Laravel preset), a
  `pint --test` step in the backend job, and the whole backend formatted once.
- `CODE_OF_CONDUCT.md` added (Contributor Covenant 2.1).
- `.env.example` no longer carries the unused Reverb block; the backend one uses
  the credentials the compose stack actually publishes.
- CONTRIBUTING explains that `php artisan test` needs a PostgreSQL and gives the
  SQLite override that a fresh clone was verified with (192 tests, 71 s).

### Added (demo)
- `php artisan workless:demo` creates a demo workspace: three workflows, 23 runs
  spread over seven days (17 completed, 3 failed, 2 partial), step results and
  logs for each, and one approval waiting for a human. Idempotent by default,
  `--fresh` rebuilds it. A fresh `docker compose up` used to land on an empty
  dashboard with an analytics page full of zeroes.

### Added (live view)
- `GET /executions/{id}/stream` streams one execution as server-sent events: a
  `snapshot` frame whenever the status, a step result or a log line changes, a
  `ping` comment every 10 s, and an `end` frame when the run reaches a terminal
  status (or after 120 s). The execution page subscribes with a plain `fetch`
  reader — bearer header included, so no token in the URL — and shows an
  "en direct" badge while frames arrive. nginx disables fastcgi buffering for
  that path only; without it the events would be held until the connection
  closed. The detail page used to render the single snapshot it fetched on load.

### Fixed (integrations)
- The integrations page was **inert, then broken**. `integrations` was written by
  its controller and read by no runner, so a user "connected" Slack and every
  Slack step still asked for a webhook by hand; on top of that the web client
  posted the flat body `{"webhook_url": …}` where the endpoint validates
  `{"config": {…}}`, so every connect answered `422`. Both are fixed.
- An `IntegrationResolver` now merges the workspace credentials under the step
  configuration at run time, for every entry point: Slack and Discord webhooks,
  Telegram bot token + chat id, an `smtp` integration driving a dedicated mailer
  (so the workspace's own server is used without touching the app config), an
  `openai`/`anthropic` key for AI steps, and any credential named by a step
  (`"integration": "github"` becomes a bearer header). Anything the step sets
  explicitly still wins, and a workspace never reads another workspace's
  credentials.
- The builder shows which integration will be used when one is connected, so the
  empty credential fields are not a mystery.

### Fixed (versioning)
- `Execution.workflow_version_id` named the last *deployed* version while
  `DispatcherJob` always runs the live steps: edit a deployed workflow and the
  execution cited a definition it never executed. A `WorkflowSnapshot` service now
  pins the graph at dispatch time (webhook, schedule, sub-workflow and manual
  runs alike) and mints a version only when the steps or connections really
  changed — moving a node or renaming a step does not. Two definitions are
  compared through a hash that ignores layout, because Postgres reorders jsonb
  keys and a naive comparison mints a version on every run.
- Deploying or executing a workflow with **no steps** was accepted (`201`) and
  produced an empty `completed` run. Both now answer `422`.

### Security
- Next.js 16.2.9 → 16.4.6 plus the transitive fixes `npm audit fix` could apply:
  `npm audit` reported 2 critical, 15 high and 15 moderate advisories, including
  a critical one in `next` itself. The tree is now at 0 vulnerabilities, with
  `tsc`, `build` and the Playwright suite still green.

### Fixed (Docker)
- `docker compose up` produced a stack that could not write: no `DB_CONNECTION`
  was passed, so Laravel fell back to SQLite inside the container and every
  insert failed on a read-only file. `DB_CONNECTION`, `CACHE_STORE` and
  `SESSION_DRIVER` are now defined once in a shared `x-app-env` anchor used by
  the API, the worker and the scheduler — the scheduler had no database at all.
- The images copied the host tree, so `COPY frontend/ ./` overwrote the Linux
  `node_modules` and `npm run build` died with exit 127. Added `.dockerignore`.
- Nothing created the schema, so a fresh `up` answered 500 on every write. A
  one-shot `migrate` service runs first and the PHP services wait on it.

### Added (suite)
- Playwright smoke test: register → template → builder renders 3 nodes → drag a
  step from the palette → save → reload → 4 nodes, and the API agrees. It runs in
  CI against the standalone build the Docker image ships.
- `v0.1.0` released with notes; the README carries a release badge.

## 2026-11-29

### Added
- The web client authenticates: `src/lib/auth.ts` owns the token, `request()`
  attaches it to every call, a 401 clears it and returns to `/login`, and the
  dashboard shell loads the real user from `/auth/me` (it used to print a
  hardcoded name). Login and register now call the API instead of redirecting
  blindly; logout revokes the token server-side.
- `loop` actually iterates: the dispatcher re-arms the body it reaches through
  success edges, places the decision after each pass, and stops on
  `max_iterations`, a 50-pass hard cap, an exit condition or an empty body.
  `execution_step_results.pass` records how many passes ran (migration included).

### Fixed
- The client sent no `Authorization` header at all, so every dashboard page was
  an empty state behind a fake login form (issue #2).
- The sidebar linked to `/dashboard/settings`, a page that does not exist.

## 2026-11-28

### Fixed
- The builder never persisted topology: a step added on the canvas carried a
  client id (`node_<ts>_<rand>`) that was sent to `/steps/NaN`, and
  `step_connections` was never written. Saving is now a reconcile (create,
  update, delete, then diff connections with id translation).
- A `schedule` step was executed like an action, so every scheduled workflow
  failed on step 1 with `No runner registered for step type: schedule`. Trigger
  types are now one constant used for entry resolution and dependency checks.
- Messaging, SQL, sub-workflow and file steps had no node type in the builder,
  so a template using them rendered an invisible node.
- The Analytics page was hardcoded sample data on gradients; it now reads real
  aggregates. `GET /analytics/summary` computes counts, success rate, average and
  median duration, a zero-filled daily series and the top workflows.
- Unauthenticated API calls without an `Accept` header returned 500
  (`Route [login] not defined`) instead of 401 JSON.
- `next.config.ts` now emits `output: "standalone"`, which the frontend image
  copies — without it the image build could not succeed.
- The code step no longer hardcodes a Windows Node path; `WORKLESS_NODE_PATH`
  defaults to `node` on `PATH`.

### Added
- Eight starter templates with a catalog-integrity test (no cycle, no orphan
  step, no unknown type, instantiable).
- Connections accept and persist `type` (`success` / `error`); a duplicate edge
  is a 409 and an edge closing a cycle is a 422.
- `docs/architecture.md`, `docs/api.md` (a recorded session), `CONTRIBUTING.md`,
  `SECURITY.md`, issue and PR templates, `.gitattributes`, `.editorconfig`.

### Removed
- Four ad-hoc scripts (`scripts/e2e_test.py`, `test_auth.sh`, `test_code_runner.py`,
  `test_e2e.sh`) that targeted a deleted local setup and duplicated the suite.
- `WORKLESS_RESEARCH.md` — a dated market note with unverified competitor claims;
  the maintained study lives in the author's vault.

## 2026-11-27

### Added
- Optimistic concurrency: `rev` on workflow reads, `409` on stale writes.
- Per-workflow `max_concurrent`, execution retention command.
- HMAC-signed webhooks and replay-safe `Idempotency-Key` deliveries.
- AI step that actually runs (OpenAI-compatible, Anthropic, Ollama), with a test
  proving the chain job → runner → persisted result.
- Discord, Slack and Telegram runners; read-only SQL, sub-workflow and file steps.
- Approval lifecycle tests (pause, approve, reject, double answer).
- Execution history with retry that resumes at the failed step, plus the detail
  page with the step timeline.

### Fixed
- Integration credentials were encrypted but never decrypted, so they were
  unusable.
- Scheduler was never registered; `schedule:check` now runs every minute.

## 2026-07-09 → 2026-07-16

### Added
- Initial Laravel + Next.js application, DAG engine, queue integration and the
  first README.
