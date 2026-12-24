# Architecture

Workless is a Laravel API that owns the graph and executes it, plus the clients
that edit the graph and read executions: a Next.js web app and a Tauri desktop
app (`docs/desktop.md`) — both speak the same `/api`. Nothing in a client is
required for a run to happen.

```
web / desktop     ──HTTP──▶  Laravel API  ──▶  DispatcherJob (queue)
                                   │                  │
                                   ▼                  ▼
                              PostgreSQL          StepRunner
                              (graph, runs)      (one runner per type)
```

## The graph

`workflows` own `steps` and `step_connections`. A connection has a `type`:

- `success` — the target becomes ready when the source succeeds;
- `error` — the target becomes ready when the source fails and its `on_error`
  mode is `continue_error_output`.

Triggers (`webhook`, `schedule`) are nodes too, but they are **never executed**:
`DispatcherJob::TRIGGER_TYPES` are skipped when the run computes its entry
points, and their `success` targets become the starting steps. A graph whose only
entry point is a trigger therefore starts on the step right after it — that is
why a cron workflow does not need a runner for its `schedule` node.

A production constraint: the API refuses an edge that would close a cycle (422)
and a duplicate edge (409). Without that, the dispatcher would keep re-queueing
the same steps forever.

## The dispatch loop

`DispatcherJob` runs one execution:

1. Load the workflow graph (steps + connections) into memory.
2. Compute in-degrees over `success` edges, ignoring trigger predecessors.
3. Seed the queue with the steps of degree zero; if a `resume_step_id`
   input is present, the queue is seeded with that single step instead and every
   other step is marked `executed`.
4. Pop a step, check that all of its non-trigger `success` predecessors have
   run; if not, push it back and take the next one.
5. Run the step through `StepRunnerService`, persist an `execution_step_results`
   row (`status`, `input_data`, `output_data`, `started_at`, `completed_at`,
   `attempt_number`, `error_message`), then enqueue its targets.
6. Finish with `completed`, `failed`, `completed_with_errors` (when a step failed
   but the run continued), `paused` (approval) or `cancelled`.

Per-workflow concurrency is enforced before the loop: when
`executions (running for that workflow) >= max_concurrent`, the job does **not**
call `release()` — that would spend the job's retry budget on a condition the
worker cannot fix. It dispatches a **new** job 15 s later carrying a wait
counter in its payload and returns; the execution stays `pending`. After 240
waits (1 h) the run is marked `failed` with a message naming `max_concurrent`,
so a run can neither jump the cap nor wait forever without saying so.

**Long delays are parked the same way.** A `delay` above
`workless.delay_inline_seconds` (30 s) is not slept in the worker: the step row
is written as `pending` with `resume_at` in `output_data._detached_delay`, the
execution's `resume_step_id` points at it, and a new dispatcher job is queued for
the wake time. Because the wake time is a row and not a process, the wait
survives a worker restart; a job that wakes early re-queues the remainder. A
parked run keeps the `running` status, so it still counts against
`max_concurrent` — it is active, just not occupying a worker.

## Failure handling

Three independent knobs, and they compose:

| Knob | Where | Effect |
|---|---|---|
| `retry_on_fail`, `max_tries`, `wait_between_tries`, backoff | step config | retries the step itself, `attempt_number` incremented |
| `on_error` = `stop` / `continue` / `continue_error_output` | step config | stops the run, continues and marks `completed_with_errors`, or routes to the `error` port |
| `POST /executions/{id}/retry` | API | new execution that resumes at the failed step with its input; upstream steps are not replayed |

The error payload carries its provenance (`step_id`, `step_type`, `attempts`,
message) so an `error_handler` step receives an error it can describe, not a
bare string.

## Loops

A `loop` step owns its body: every step reachable from it through `success`
edges. It runs, and while the runner answers `loop_complete: false` the
dispatcher re-arms the body (clears those steps from the "already executed" set)
and queues them again, with the loop step placed *behind* them so the decision
always comes after a real pass.

Three guards stop a runaway loop:

| Guard | Where |
|---|---|
| `max_iterations` (default 3, clamped 1–50) | step config, read by `LoopRunner` |
| `LOOP_HARD_CAP = 50` | `DispatcherJob`, whatever the config says |
| an empty body | the loop completes instead of spinning on nothing |

Each pass bumps `execution_step_results.pass` for the steps it executes, so the
timeline shows that the body ran three times instead of looking like a single
run. The exit condition (`condition_field` / `condition_operator` /
`condition_value`) is evaluated by `LoopRunner` with `data_get`, so nested paths
work.

## Which definition ran

`DispatcherJob` executes the **live** steps. So `Execution.workflow_version_id`
cannot just point at the last deploy: edit a deployed workflow and the execution
would cite a definition it never ran. `WorkflowSnapshot::pin()` runs at dispatch
time for every entry point (manual, webhook, schedule, sub-workflow) and mints a
version only when the steps or the connections actually changed. The fingerprint
ignores layout and labels (moving a node is not a version) and canonicalises keys
recursively, because PostgreSQL reorders the keys of a jsonb object on the way
back out.

## Live view

`GET /executions/{id}/stream` answers `text/event-stream`: a `snapshot` frame when
the status, a step result or the log count changes, a `ping` comment every 10 s,
and an `end` frame when the status is terminal or after 120 s. It reads the same
tables as `GET /executions/{id}`; the client parses it with a `fetch` reader (so
the bearer token stays in a header) and writes the payload straight into the
react-query cache. nginx buffers fastcgi responses by default, so `nginx.conf`
turns buffering off for that path alone.

## Workspace credentials

Steps never carry a copy of a secret if the workspace already stored one. An
`Integration` row holds an encrypted config; `IntegrationResolver` merges it under
the step configuration at run time (Slack and Discord webhooks, Telegram token and
chat id, an `smtp` server, an `openai`/`anthropic` key, or any credential a step
names with `"integration": "github"`). Anything the step sets itself wins, and a
workspace never reads another workspace's credentials.

## Optimistic concurrency

`GET /workflows/{id}` returns `data.rev`, a sha256 over the workflow row, its
steps ordered by id and its connections. Every write (`PUT /workflows/{id}`,
step create/update/delete) accepts `rev`; on mismatch the API answers `409` with
the current revision. The builder chains the `rev` returned by each write, so two
open tabs cannot silently overwrite each other.

The save in the builder is a *reconcile*: create the steps that only exist on the
canvas (their client ids look like `node_<ts>_<rand>`), update the ones that
already exist, delete the ones removed, then diff the connection set. This is why
a newly drawn arrow is persisted with the real step id from the create pass.

## A run reads the live graph

`DispatcherJob` loads `$execution->workflow->steps()` at every step boundary: the
execution's pinned version is the *record* of what ran, not the path it runs. Two
consequences, both deliberate:

- an edit that lands while a run is in flight (step added, config changed) reaches
  the remaining steps — `replay` is the way to prove an old definition, because it
  materialises the pinned one into a throwaway workflow;
- `POST …/versions/{v}/restore` is refused while a `pending`, `running` or `paused`
  execution exists: restore deletes every step, and `resume_step_id` is
  `nullOnDelete`, so a paused run would silently restart from the top on a graph it
  never started with.

## Storage

| Table | Role |
|---|---|
| `workflows`, `steps`, `step_connections` | the graph |
| `workflow_versions` | snapshot of the graph; written on deploy, and re-written at dispatch when the live steps no longer match the last one |
| `executions`, `execution_step_results`, `execution_logs` | what happened |
| `webhook_triggers` | token + HMAC secret (encrypted at rest) |
| `schedules` | cron rows evaluated by `schedule:check` every minute |
| `approval_requests` | human-in-the-loop pauses |
| `integrations` | credentials, encrypted with `APP_KEY`, never returned in plaintext |

## Summary statistics

`GET /analytics/summary?days=N` aggregates the executions of the caller's
workspace over a rolling window: counts by status, success rate (succeeded /
finished), average and median duration, a zero-filled per-day series, and the six
most executed workflows with their own success rate. Day bucketing is portable
(`strftime` on SQLite, `to_char` on PostgreSQL) so the same query runs in tests
and in production.
