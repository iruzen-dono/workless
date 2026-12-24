# Contributing

Thanks for looking. The fastest way to get a change merged is to make it
verifiable.

## Before you start

- Bugs: open an issue with the request/response or the failing test.
- Behaviour changes: say which test proves the new behaviour. A PR that only
  changes prose in `WORKLESS.md` is fine, but it must match the code.
- Do not add a step type, an endpoint or a template without its test.

## Local setup

```bash
cd backend && composer install && cp .env.example .env && php artisan key:generate && php artisan migrate
cd ../frontend && npm install
```

PostgreSQL is what CI uses. For a quick loop, SQLite is enough:

```bash
cd backend
DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test
```

## The checks CI runs

| Check | Command | Needs |
|---|---|---|
| PHP formatting | `cd backend && ./vendor/bin/pint --test` | nothing, `vendor/` is enough |
| Backend suite | `cd backend && php artisan test` | a PostgreSQL, or the SQLite override below |
| Frontend types | `cd frontend && npx tsc --noEmit` | `npm ci` |
| Frontend lint | `cd frontend && npm run lint` | `npm ci` |
| Frontend build | `cd frontend && npm run build` | `npm ci` |
| Browser smoke (Playwright) | `cd frontend && npm run test:e2e` | `npx playwright install chromium` |
| Accessibility (axe: login, schedules, integrations, and colour contrast across ten dashboard pages) | `cd frontend && npx playwright test e2e/a11y.spec.ts` | `npx playwright install chromium` |
| Desktop (Tauri) | `cd desktop && npm run typecheck && npm test && npm run build` then `cargo check` in `desktop/src-tauri` | Rust (MSVC) + npm |

`phpunit.xml` points at PostgreSQL (`workless_test` / `workless` /
`workless_secret`). CI starts that database as a service; locally the fastest
equivalent is to let the compose stack provide it:

```bash
docker compose up -d postgres
cd backend && php artisan test
```

Or skip the database entirely — this override wins over `phpunit.xml` and is the
path a fresh clone was verified with:

```bash
cd backend && DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test
```

With Docker, `make test` runs the suite and the frontend checks; `make fmt`
applies Pint and `make fmt-check` only reports.

Run them before pushing; a red CI costs a round trip.

## Style

- PHP: Laravel conventions, enforced by **Pint** (`backend/pint.json`, Laravel
  preset). Run `make fmt` or `cd backend && ./vendor/bin/pint` — the backend job
  fails on `pint --test`. No facades in models, no business logic in controllers
  beyond validation and shaping the response.
- TypeScript: no `any` (CI is clean of it), components stay small, API calls go
  through `src/lib/api.ts`.
- Commits: `type(scope): imperative summary`, one topic per commit, body explains
  the *why* and names the test that covers it.
- Migrations: portable between PostgreSQL and SQLite — no `USING` clauses, no
  driver-specific casts outside `DB::connection()->getDriverName()` branches.

## Try the app before you change it

```bash
docker compose up -d
docker compose exec backend php artisan workless:demo
# http://localhost:3000 — demo@workless.test / demo-workless
```

The demo workspace has three workflows and a week of runs, including a failure
and an approval waiting for a decision, so every page has something in it.

## Pull requests

- Claim the issue first: a one-line comment ("taking this") is enough, and it
  stops two people writing the same patch.
- Work on a branch: `fix/`, `feat/`, `docs/`, `test/` or `chore/` + a short slug.
  Normal work never lands on `main` directly. The maintainer keeps one narrow
  exception — an admin bypass for a release fix that cannot wait — documented in
  `AGENTS.md`; everything else, including their own work, goes through a PR.
- One concern per PR. If you touch the engine and the UI, split it.
- Describe the failure mode you fixed, not the files you touched.
- Link the issue, and paste the test output that proves it.
- **Do not edit `CHANGELOG.md`.** Say what you fixed in the PR description; the
  maintainer writes the entry under `## [Unreleased]` at merge time. Release notes
  are written from that file, so a fix that is not in it does not reach the
  release — but the section is one shared block, and every open PR that adds a
  line to it conflicts with every other. (This *used* to be the instruction, which
  is why older branches carry the line: it is dropped at merge, not by rebasing.)
- `main` is protected: your PR cannot merge until the nine CI checks are green (backend, frontend, e2e, images, desktop, ops, analyse PHP, analyse TS / CodeQL), and
  the branch cannot be force-pushed.

## Releasing

Maintainers follow [`docs/RELEASING.md`](./docs/RELEASING.md): a version is
tagged only on a commit whose CI is green and whose gates (backend suite, Pint,
`tsc`, lint, `next build`, the browser suite, the real Docker stack) were run and
observed — not inferred from a previous run.

## Reporting a security issue

Do not open a public issue — see [`SECURITY.md`](./SECURITY.md).
