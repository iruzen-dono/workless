# Operations

What to watch on a running instance, and what to do when it says something is wrong.

The engine is built so that a failure of its *own* machinery is visible: a run whose worker died is
failed by `workless:reap`, a workflow that keeps failing says so once, a schedule that stopped is
counted by `workless:schedule-health`. What no process can report is **its own death** — a dead
scheduler, an empty queue worker, a database that stopped answering. That is the scraper's job.

## Scrape

The six alerts below are shipped, not described: `docker-compose.ops.yml` runs
Prometheus and Alertmanager against the stack's own network.

```bash
docker compose -f docker-compose.ops.yml up -d      # Prometheus :9090, Alertmanager :9093
docker compose -f docker-compose.ops.yml down
```

Prometheus scrapes `nginx:80/api/metrics` every 30 s and loads `ops/prometheus/alerts.yml`;
its **Status → Targets** page must show `workless` UP, and **Alerts** shows the six rules
with their state. Both UIs bind to `127.0.0.1` only.

Nothing is pushed anywhere until you say where: `ops/alertmanager/alertmanager.yml` ships a
receiver with no integration, so the alerts are visible in Alertmanager and nowhere else.
Replace its body with a `webhook_configs` entry pointing at your relay and restart — the file
has the exact block to paste. Alertmanager refuses to boot on an empty `url`, which is why it
is not pre-filled with a guess.

```
GET /api/metrics          # Prometheus text, no token, throttled per IP
```

Exposed series: `workless_up`, `workless_workflows_total{status}`, `workless_executions_total{status}`,
`workless_schedules_total{is_active}`, `workless_queue_pending`, `workless_queue_failed`,
`workless_code_step_enabled`, `workless_heartbeat_timestamp`, and
`workless_execution_duration_seconds` — a histogram of finished runs (cumulative buckets at
0.1 / 0.5 / 1 / 5 / 15 / 60 / 300 s, plus `_sum` and `_count`; `failed` excluded, because a failed
run's duration measures how long the failure took).

All of them are aggregate counts: no workspace, no workflow name, no payload. On a public instance
you can turn the endpoint off (`WORKLESS_METRICS_ENABLED=false` → 404) and scrape from inside the
network instead.

`workless_heartbeat_timestamp` is written every minute by `workless:heartbeat` into the cache. It
needs a cache store **shared by the API and the scheduler** — Redis in the shipped stack. On a
`CACHE_STORE=array` instance the gauge is always `0` and the alert below would fire forever: do not
arm it there.

## Six alerts, and what each one means

| Alert | Expression | What it means | First thing to do |
|---|---|---|---|
| **Scheduler is dead** | `time() - workless_heartbeat_timestamp > 300` | Nothing is ticking: no cron workflow fires, no reaping, no retention. The heap of missed runs is invisible until this alert. | `docker compose ps scheduler`, then `docker compose logs scheduler`. The first tick after restart reports the whole gap via `workless:schedule-health`. |
| **Queue is backing up** | `workless_queue_pending > 50` for 10 min | Runs are created faster than workers drain them, or the worker is down. | `docker compose ps queue && docker compose logs queue`; check `max_concurrent` and the per-step budgets before adding workers. |
| **Jobs are failing** | `workless_queue_failed > 0` for 15 min | `failed_jobs` is a gauge and a corpse stays in the table until someone retries or forgets it: the alert holds as long as failed jobs are waiting. The dispatcher crashed outside its own try block (fatal error, OOM). The `DispatcherJob::failed()` handler marks the run failed and rings the webhook, but the job left a corpse. | `GET /queue/failed` in the UI, read the exception, then retry or forget. |
| **Nothing runs at all** | `sum(increase(workless_executions_total[24h])) == 0` while `workless_workflows_total{status="active"} > 0` | Either nobody uses it, or creation is broken (webhooks 401, schedules disabled). The per-status `workless_executions_total` series are gauges: sum them before comparing, or a flat status fires the alert while runs are completing. | Check `workless_schedules_total{is_active="active"}`; run `php artisan workless:schedule-health`. |
| **Runs are slowing down** | `histogram_quantile(0.95, sum by (le) (rate(workless_execution_duration_seconds_bucket[1h]))) > 30 and > 2 * histogram_quantile(0.95, sum by (le) (rate(workless_execution_duration_seconds_bucket[24h] offset 1d)))` | The engine still finishes runs, but p95 is twice what it was at the same hour yesterday — a slow provider, a heavier graph, a saturated database. Nothing else in this table catches it: every other alert asks *is it broken*, this one asks *is it worse*. | Compare the workflow that grew with its last definitions (`/history` → diff) before touching the worker pool; a doubled p95 is usually one step, not the queue. |
| **Metrics unreachable** | `up{job="workless"} == 0` for 5 min | Prometheus cannot scrape the instance: the API is down or `/api/metrics` moved. The one failure the engine's own gauges cannot cover — nobody is reporting. | `docker compose ps backend`, `curl -i localhost:8000/api/metrics`; check `WORKLESS_METRICS_ENABLED` and the nginx route. |

The expressions are evaluated by `promtool test rules ops/prometheus/alerts.test.yml` in CI:
`promtool check rules` only parses the file and said SUCCESS on three rules that could never
fire as written.

The duration histogram is cumulative over every finished run, so `rate()` behaves as usual and the
comparison stays valid without the engine remembering anything. Drop the `> 30` floor on an instance
whose runs are naturally short, or a 40 ms → 90 ms move will page you.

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

## Backup and restore

Two commands, and one trap they exist to close.

```bash
make backup                                   # ./backups/workless-<utc>.dump + .appkey + .manifest
make restore FILE=backups/workless-<utc>.dump # stops the writers, restores, migrates, restarts
```

`BACKUP_DIR` and `BACKUP_KEEP` (default 7) are read from the environment — point
`BACKUP_DIR` at another disk, because a backup on the volume it protects is not a backup:

```bash
BACKUP_DIR=/mnt/nas/workless BACKUP_KEEP=30 ./scripts/backup.sh
```

**The trap: a dump alone is not a backup.** Integration credentials and Assistant
provider keys are encrypted with `APP_KEY`. Restore the database under a different key
and every credential comes back as a blob the application cannot read — the rows are
there, the secrets are not, and nothing says so until an integration fails. So
`backup.sh` writes `workless-<stamp>.appkey` beside the dump, read from the **running
backend** (the key the rows were actually encrypted with, which is not always the one in
a `.env` somebody edited). `restore.sh` compares it to the key the stack is running and
prints the difference before you confirm.

Guard that file. It is written `0600`, but POSIX mode bits are advisory on NTFS: on
Windows `chmod` reports success and changes nothing, so restrict the folder's
permissions by hand. `backups/` is gitignored — a dump carries every workspace's
credentials.

Restoring is destructive and says so: it prints the file, refuses anything
`pg_restore -l` cannot read, asks for the word `restore`, stops the queue worker and the
scheduler first (a restore under a running writer produces rows nobody can explain),
restores with `--clean --if-exists`, runs the migrations the dump may predate, and
starts the writers again.

Verified end to end on a live instance: dump of 111 043 bytes, 248 TOC entries,
restored into a throwaway database — 29 tables, 11 workflows, 33 executions, 3 users,
3 integrations, identical to the source.

## Retention, and the runs it must not touch

`workless:purge-executions` deletes finished runs older than `WORKLESS_RETENTION_DAYS`
(30 by default, `0` disables) every day at 03:15. It also deletes the Assistant messages and
the effect claims from the same window.

That schedule is how the engine's own promise was being broken: a definition is pinned per
execution, two runs compare field by field, a replay re-executes the pinned definition — and
then a cron job removed the run, silently, a month later. A **pinned** execution is exempt:
`POST /api/executions/{id}/pin` (an optional `{"note": "..."}`), `DELETE` on the same path to
let retention take it again. The button is on the execution page, next to *Rejouer*.

Only a finished run can be pinned — there is nothing to keep about a run still writing its own
history — and pinning twice keeps the first date instead of moving it. `--dry-run` says how many
pinned runs it would keep, so a count that looks wrong is explained rather than mysterious.

## When a run waits for an approval that never comes

An approval gate is the other way a run waits without working: it is `paused`, a status the
running cutoff above never looks at. The request carries its deadline (`expires_at`, written at
creation: `WORKLESS_APPROVAL_TTL_HOURS`, 72 h). Past it, `workless:reap` fails the run with the
reason, the run's log gets a `warn` line and the workflow's failure webhook rings — an approval
nobody answers is a failure like any other, not a silence. A row answered after the deadline is
refused (422) with the same outcome. Rows that predate the column are backfilled from their
creation date — and the deadline is a rule of the model itself: a request created by hand (the demo
seed, an import) gets it too.

Cancelling a `paused` run closes its request (`cancelled`, `responded_at` set): the run is
`cancelled`, a late answer is refused (422) and never resumes it, and the reaper does not turn a
cancelled run into a failure — it only expires requests whose run is still `paused`. The approvals
page lists the request under **Cancelled**.
