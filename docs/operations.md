# Operations

What to watch on a running instance, and what to do when it says something is wrong.

The engine is built so that a failure of its *own* machinery is visible: a run whose worker died is
failed by `workless:reap`, a workflow that keeps failing says so once, a schedule that stopped is
counted by `workless:schedule-health`. What no process can report is **its own death** — a dead
scheduler, an empty queue worker, a database that stopped answering. That is the scraper's job.

## Scrape

```
GET /api/metrics          # Prometheus text, no token, throttled per IP
```

Exposed series: `workless_up`, `workless_workflows_total{status}`, `workless_executions_total{status}`,
`workless_schedules_total{is_active}`, `workless_queue_pending`, `workless_queue_failed`,
`workless_code_step_enabled`, `workless_heartbeat_timestamp`.

All of them are aggregate counts: no workspace, no workflow name, no payload. On a public instance
you can turn the endpoint off (`WORKLESS_METRICS_ENABLED=false` → 404) and scrape from inside the
network instead.

`workless_heartbeat_timestamp` is written every minute by `workless:heartbeat` into the cache. It
needs a cache store **shared by the API and the scheduler** — Redis in the shipped stack. On a
`CACHE_STORE=array` instance the gauge is always `0` and the alert below would fire forever: do not
arm it there.

## Four alerts, and what each one means

| Alert | Expression | What it means | First thing to do |
|---|---|---|---|
| **Scheduler is dead** | `time() - workless_heartbeat_timestamp > 300` | Nothing is ticking: no cron workflow fires, no reaping, no retention. The heap of missed runs is invisible until this alert. | `docker compose ps scheduler`, then `docker compose logs scheduler`. The first tick after restart reports the whole gap via `workless:schedule-health`. |
| **Queue is backing up** | `workless_queue_pending > 50` for 10 min | Runs are created faster than workers drain them, or the worker is down. | `docker compose ps queue && docker compose logs queue`; check `max_concurrent` and the per-step budgets before adding workers. |
| **Jobs are failing** | `increase(workless_queue_failed[15m]) > 0` | The dispatcher crashed outside its own try block (fatal error, OOM). The `DispatcherJob::failed()` handler marks the run failed and rings the webhook, but the job left a corpse. | `GET /queue/failed` in the UI, read the exception, then retry or forget. |
| **Nothing runs at all** | `increase(workless_executions_total[24h]) == 0` while `workless_workflows_total{status="active"} > 0` | Either nobody uses it, or creation is broken (webhooks 401, schedules disabled). | Check `workless_schedules_total{is_active="active"}`; run `php artisan workless:schedule-health`. |

## The two commands that repair

```bash
php artisan workless:reap --dry-run     # what would be failed, and why
php artisan workless:reap               # every 5 min by the scheduler; also safe by hand
php artisan workless:schedule-health    # what each active schedule owed and did not deliver
php artisan workless:schedule-health --notify
```

`reap` is what unblocks a workflow after a deploy killed a worker: the ghost execution held a
`max_concurrent` slot, froze the version history (a restore answers 409 while any `pending`/`running`
exists) and never rang the failure webhook. It marks it `failed` *and* rings, so the alert somebody
set up actually arrives.

Both are idempotent: running them twice changes nothing the second time. `--dry-run` is the safe
first call on an instance you do not know yet.

## When a run is stuck but the worker is alive

A `running` execution that is *not* reaped is doing work: the cutoff is `WORKLESS_REAP_MINUTES`
(30), above the 540 s step budget, so a slow step is never killed. If it looks stuck for longer than
that, the worker is the suspect — check the job's own logs before raising the cutoff.
