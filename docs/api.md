# API

All routes are under `/api`. Everything except `POST /auth/register`,
`POST /auth/login`, `POST /auth/forgot-password`, `POST /auth/reset-password`
and `POST /webhook/{token}` requires a Sanctum bearer token.

**Frozen at 1.0.0.** From `v1.0.0` on, a breaking change to `/api` is a major
version and additions land in minor releases (`docs/RELEASING.md`).

Full list, generated from the app itself:

```bash
cd backend && php artisan route:list --path=api      # 93 routes
```

## A real session

The transcript below was recorded against a local instance (SQLite,
`QUEUE_CONNECTION=sync`, `php artisan serve --port=8123`). Values are trimmed;
the token is a real one from that throwaway database.

### Register — creates the user, its workspace and its team

```bash
curl -s -X POST localhost:8123/api/auth/register \
  -H 'Content-Type: application/json' -H 'Accept: application/json' \
  -d '{"name":"Demo","email":"demo@workless.test","password":"Password123!","password_confirmation":"Password123!","workspace_name":"Demo workspace"}'
```

```json
{"message":"Registration successful.","data":{
  "user":{"name":"Demo","email":"demo@workless.test","id":1},
  "token":"1|BNEpIcnOGyrZlcgLj8ua2IdqbI5Mb3b9qQXnGGPw10576695",
  "workspace":{"name":"Demo workspace","slug":"demo-workspace-fpf3","id":1}}}
```

```bash
TOKEN=1|BNEpIcnOGyrZlcgLj8ua2IdqbI5Mb3b9qQXnGGPw10576695
```

### Templates

```bash
curl -s localhost:8123/api/templates -H "Authorization: Bearer $TOKEN" -H 'Accept: application/json'
```

```
8 templates
- saas-health-telegram   | Mes SaaS : sonde de santé → Telegram         | 3 steps
- deploy-smoke-test      | Push sur main → vérifier que le site répond  | 4 steps
- quote-followup         | Devis sans réponse → relance à J+3           | 4 steps
- sonarr-episode         | Sonarr / Radarr : épisode prêt → Telegram    | 3 steps
- ai-triage              | Ticket entrant → triage IA → Discord         | 3 steps
- approval-publish       | Brouillon → validation humaine → publication | 5 steps
- runs-digest            | Bilan des exécutions Workless → Telegram     | 4 steps
- github-release-discord | Nouvelle release GitHub → Discord            | 3 steps
```

```bash
curl -s -X POST localhost:8123/api/templates/ai-triage -H "Authorization: Bearer $TOKEN"
# 201 {"message":"Workflow created from template.","data":{"id":1,"name":"Ticket entrant → triage IA → Discord",...},
#      "rev":"656ce63ff3b68a7c5b1a4cc950e2585e44c3dbe2ea1c21b98d43503d48e0d9fd"}
```

### Build a two-step workflow by hand

```bash
curl -s -X POST localhost:8123/api/workflows -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  --data-raw '{"name":"Smoke: hello","description":"Deux etapes, aucune dependance externe","status":"active"}'
# 201 {"data":{"id":2,"name":"Smoke: hello","status":"active",...}}
```

```bash
# a schedule trigger (never executed) and a transform step
curl -s -X POST localhost:8123/api/workflows/2/steps -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  --data-raw '{"step_type":"schedule","label":"Chaque matin","position_x":0,"position_y":100,"config":{}}'
# 201 {"data":{"id":4,...}}

curl -s -X POST localhost:8123/api/workflows/2/steps -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  --data-raw '{"step_type":"transform","label":"Dire bonjour","position_x":260,"position_y":100,"config":{"operation":"format","template":"hello from workless"}}'
# 201 {"data":{"id":5,...}}

curl -s -X POST localhost:8123/api/workflows/2/step-connections -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  --data-raw '{"source_step_id":4,"target_step_id":5}'
# 201 {"message":"Connection created.","data":{"type":"success","source_step_id":4,"target_step_id":5}}
```

### Run it

```bash
curl -s -X POST localhost:8123/api/workflows/2/execute -H "Authorization: Bearer $TOKEN"
# 201 {"message":"Execution created.","data":{"workflow_id":2,"status":"pending","id":1}}

curl -s localhost:8123/api/executions/1 -H "Authorization: Bearer $TOKEN"
```

```
status: completed | duration_ms: 706
 - Dire bonjour | completed | {"success": true, "result": "hello from workless", "operation": "format", "attempts": 1}
```

Only one step result: the `schedule` node was used as an entry point and never
executed. That is the documented behaviour, and it is asserted in
`TemplateTest::test_a_schedule_trigger_does_not_execute_as_a_step`.

The run input is a JSON object of fields the first step reads — send it as
`input` or `input_data`, the two names are the same field. A bare string is
taken as the payload itself and passed under `text`
(`{"input":"une phrase"}` → `{"text":"une phrase"}`), and a list is refused
with a `422` on `input` instead of being guessed at.

### The audit pack

```bash
curl -s localhost:8123/api/executions/1/audit -H "Authorization: Bearer $TOKEN" -o pack.json
```

`GET /api/executions/{id}/audit` is the artefact you hand to someone who asks
"show me what ran": the pinned definition, the execution row, every step result
with its attempt count, and the logs. Nothing secret is included: integrations are
never resolved, and the credential values of the embedded definition (`api_key`,
`bot_token`, `webhook_url`, `headers` — see `App\Support\SecretRedactor`) are
masked `[redacted]`, since the share link below opens the same document to
someone without an account. It is served as a download
(`Content-Disposition: attachment`).

A run can also be **shared**, without giving anyone an account:
`POST /api/executions/{id}/audit/share` mints a signed URL (7 days by default,
`WORKLESS_AUDIT_SHARE_DAYS`) that opens the same document at `GET /api/audit/{id}`.
The run's secret travels inside the URL, so `DELETE .../audit/share` revokes every
link ever minted for that run at once — and a revoked link answers **404**, not
"forbidden", so it cannot be used to confirm the run exists.

The same pack exists as a **document**: `GET /api/executions/{id}/audit.html`
answers `text/html`, one self-contained file (no script, no external asset,
`@media print` inverts it to paper). It is what you open when you have to explain
a run to a person rather than to a tool.

The shape is published as [`audit.schema.json`](audit.schema.json) (JSON Schema
draft-07), so a downstream tool validates the pack instead of reverse-engineering
it. `AuditSchemaTest` generates a real pack and fails when the two drift; bumping
the `schema` string without publishing a new file fails it too.

`POST /api/executions/{id}/replay` runs the pinned definition again, not the
current graph — edit the workflow and the replay still executes what the source
run executed.

### Failure alerts

A workflow can name one webhook that is called when a run *fails*
(`completed_with_errors` does not count — the graph continued). The body carries the audit
coordinates, not just "it broke":

```bash
# arm the alert (only these two fields move; `rev` is optional)
curl -s -X PUT localhost:8000/api/workflows/12 \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"failure_webhook_url":"https://hooks.slack.com/services/…","failure_webhook_format":"slack"}'
# 200 {"message":"Workflow updated.","data":{…},"rev":"…"}
#
# failure_webhook_format: generic (default) | slack ({text}) | discord ({content})
# empty url = silence; the URL goes through the same target guard as a step:
# a private endpoint needs WORKLESS_HTTP_ALLOW_PRIVATE=true
```

The call is fire-and-forget: an unreachable endpoint writes a `warn` line in the run's own
log and cannot change the run's outcome.

**When the workflow keeps failing, say so.** One `execution.failed` per run is a bug; the
same one every twenty minutes is a workflow nobody has fixed. A workflow can carry a rate
rule — and the alert then fires once per window, on the run that crosses it:

```bash
# "tell me when this workflow fails 4 times within 60 minutes"
curl -s -X PUT localhost:8000/api/workflows/12 \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"failure_threshold_count":4,"failure_threshold_minutes":60}'
# 422 if count < 2 (that is just the per-run alert), minutes outside 1..1440, or
# if only one of the two is sent — the pair is the rule (required_with)
# null on both disables it; it reuses failure_webhook_url/_format
```

The generic body is `{"event":"workflow.failure_threshold","workflow":{…},"window":{"minutes":60,"failures":4,"threshold":4},"last_execution":{…},"url":"…"}`;
Slack and Discord get one line: `Workflow "…" failed 4 times in 60 minutes (threshold: 4). Last: run #… — …`.
The cooldown is the window itself: after an alert, no new one until `failure_threshold_alerted_at`
falls out of it. A threshold needs a channel: with no `failure_webhook_url` the crossing is written
as a `warn` line in the run's own log, nothing is sent, and the window is **not** consumed — adding
the webhook later makes the next failure ring.

**A schedule that stopped is silent.** `schedule:check` fires what is due and says nothing about
what was due and never happened — and a dead schedule looks exactly like a working one. Ask the
engine:

```bash
php artisan workless:schedule-health            # count, store, warn
php artisan workless:schedule-health --notify   # also ring the workflow webhook
php artisan workless:schedule-health --dry-run  # report only
```

For every active schedule it counts the occurrences the cron owed since `last_run_at` (schedule
timezone, 2-minute grace for the current tick), stores `missed_since` and `missed_count`, and logs
a warning. With `--notify`, the workflow webhook receives
`{"event":"schedule.missed","workflow":{…},"schedule":{"cron_expression":…,"last_run_at":…},"missed":{"occurrences":3,"since":…},"url":"…"}`
at most once per six hours. `CheckSchedules` clears the measurement when the schedule fires again.
Scheduled hourly at :05.

Honest limit: if the scheduler process itself is dead, this command does not run either. It catches
an individual schedule that stopped while the scheduler runs, and the whole gap on the first tick
after a restart.

### Numbers

```bash
curl -s 'localhost:8123/api/analytics/summary?days=7' -H "Authorization: Bearer $TOKEN"
```

```json
{"data":{"window_days":7,"totals":{
  "workflows":1,"active_workflows":0,"executions":0,
  "succeeded":0,"failed":0,"running":0,
  "success_rate":null,"avg_duration_ms":null,"median_duration_ms":null}}}
```

Zeroes here were read *before* the run above; after it, `executions` is 1 and
`success_rate` is `100`. The point of the endpoint is that it never invents a
number: with no data it returns `null`, not `0 %`.

### Refusals worth knowing

```bash
curl -s localhost:8123/api/workflows        # no token, no Accept header
# 401 {"message":"Unauthenticated."}

# an edge that would close a loop
# 422 {"message":"This connection would create a cycle."}
# the same edge twice
# 409 {"message":"This connection already exists."}
# a stale graph revision on write
# 409 {"message":"This workflow changed since you loaded it. Reload before saving.","rev":"<current rev>"}
# retrying a run that is still going
# 422 {"message":"Only finished executions can be retried."}
# replay an execution with the definition it used, even after the workflow changed
curl -s -X POST localhost:8000/api/executions/1/replay \
  -H "Authorization: Bearer $TOKEN"
# 201 {"message":"Replay started.","data":{"id":7,"workflow_id":9,...},"replayed_from":1}
# 422 {"message":"Only finished executions can be replayed."}
# 422 {"message":"This execution has no pinned definition to replay."}

# version history: what the workflow was, and going back to it
curl -s localhost:8000/api/workflows/1/versions -H "Authorization: Bearer $TOKEN"
# 200 {"data":[{"version_number":7,"steps":3,"executions_count":12,"is_current":true}, ...]}

curl -s localhost:8000/api/workflows/1/versions/42 -H "Authorization: Bearer $TOKEN"
# 200 {"data":{"version_number":3,"definition":{"steps":[...],"connections":[...]}}}

curl -s -X POST localhost:8000/api/workflows/1/versions/42/restore \
  -H "Authorization: Bearer $TOKEN"
# 200 {"message":"Restored version 3 as version 8.","data":{"restored_from":3,"version":8,...}}
# 409 while an execution is pending, running or paused (an approval gate) · 422 if the version has no steps

# what changed between two pinned definitions (the run used 3, the graph is now 8)
curl -s localhost:8000/api/workflows/1/versions/42/diff/57 -H "Authorization: Bearer $TOKEN"
# 200 {"data":{"from":{"version_number":3},"to":{"version_number":8},
#      "steps":{"added":[{"id":31,"label":"Archive","step_type":"file_upload"}],
#               "removed":[],
#               "changed":[{"id":10,"label":"Fetch","fields":{
#                   "label":{"from":"Fetch","to":"Fetch the invoice"},
#                   "config":{"url":{"from":"https://a.test","to":"https://b.test"}}}}]},
#      "connections":{"added":[],"removed":[{"from_step_id":10,"to_step_id":11}]},
#      "summary":{"steps_added":1,"steps_removed":0,"steps_changed":1,
#                 "connections_added":0,"connections_removed":1}}}
# positions are ignored on purpose: moving a node does not change what the run does

# compare this run with another one of the same workflow (default: last success)
curl -s "localhost:8000/api/executions/1/compare?with=2" \
  -H "Authorization: Bearer $TOKEN"
# 200 {"data":{"left":{...},"right":{...},"same_definition":true,
#           "first_divergence":{"step_id":12,"label":"Notify",
#                               "left_status":"failed","right_status":"completed"},
#           "steps":[{"step_id":11,...,"same_input":false,"same_output":false,
#                     "input":{"left":{"json":"{\"amount\":12}","truncated":false},
#                              "right":{"json":"{\"amount\":13}","truncated":false},
#                              "changes":{"truncated":false,"items":[
#                                 {"path":"amount","kind":"changed","left":"12","right":"13"}]}},
#                     "output":{...}}, ...]}}
# 422 {"message":"Both executions must belong to the same workflow."}

# the payloads are sent only when they differ (same_* already says when they do
# not) and capped at 4 KB per side, with "truncated": true past the cap

# `changes` is the same difference, field by field: both payloads are walked
# together, maps descend into `key`, lists into `[i]`, and every leaf that
# moved is one line — `path`, `kind` (changed|added|removed), and both values
# already reduced to one scalar capped at 120 characters. Equal subtrees are
# pruned, so a 40-key object with one field changed yields one line. The list
# stops at 50 entries and says "truncated": true.

# the audit pack: definition + inputs + step results + logs, as a file
curl -sJ localhost:8000/api/executions/1/audit -H "Authorization: Bearer $TOKEN"
# writes workless-execution-1.audit.json (schema workless.execution.audit/v1)

# watch a run live: server-sent events, one `snapshot` frame per change
curl -N -s localhost:8000/api/executions/1/stream \
  -H "Authorization: Bearer $TOKEN" -H 'Accept: text/event-stream'
# retry: 2000
# event: snapshot
# data: {"data":{"id":1,"status":"running","step_results":[…],"logs":[…]}}
# event: end          <- sent once the status is terminal, or after 120 s

# integrations carry their fields inside a `config` object
curl -s -X POST localhost:8000/api/integrations/slack/connect \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"config":{"webhook_url":"https://hooks.slack.com/services/T/B/X"}}'
# 201 {"message":"Integration connected.","data":{"type":"slack", ...}}
# the flat body {"webhook_url": "..."} is a 422

# deploying or running a graph with no step
# 422 {"message":"A workflow needs at least one step before it can be deployed."}
# 422 {"message":"This workflow has no steps to run."}
```

## API keys

External callers do not need a user session: an admin mints a key and the caller
sends it in the same `Authorization: Bearer` header Sanctum uses.

```bash
curl -s -X POST localhost:8123/api/keys -H "Authorization: Bearer ***" \
  -H 'Content-Type: application/json' \
  --data-raw '{"name":"CI","rate_limit":30}'
# 201 {"data":{"id":1,"name":"CI","key":"wk_…","expires_at":null,"rate_limit":30,"quota":30}}

curl -s localhost:8123/api/workflows -H "Authorization: Bearer ***"
```

- the plaintext is returned **once**; only its SHA-256 is stored
- **each key carries its own ceiling**: `rate_limit` (requests per minute, 1–10000) at
  creation, null meaning the instance default (`WORKLESS_RATE_API`, 120). Past it the
  request answers `429` with `Retry-After`, `X-RateLimit-Limit` and
  `X-RateLimit-Remaining: 0`, and the message names the limit. Two keys never share a
  bucket, so one noisy client cannot spend another's budget
- `GET /api/keys` lists `name`, `last_used_at`, `created_at`, `rate_limit` and the
  effective `quota`, never the secret
- `POST /api/keys/{id}/rotate` replaces a key **in one transaction**: the new key carries the same
  name, ceiling and expiry, the plaintext is returned once, and the old key stops working in the
  same breath — no window where the caller has no key at all, and never two live secrets
  (`201`, body `{data:{…,"key":"wk_…","rotated_from":<old id>}}`). Rotating an expired key answers
  `422`: the caller decides, they do not inherit a dead contract. The key also inherits its
  rate-limit bucket: rotating does not reset the window, so a throttled caller cannot breathe by
  changing the secret
- `DELETE /api/keys/{id}` revokes it
- a key is scoped to its workspace: another workspace's workflow answers 404
- a key cannot mint or revoke keys — that stays an admin session action
- `expires_at` is optional; an expired key is refused like a revoked one

## Conventions

- Errors are JSON on any `/api/*` path, whatever the `Accept` header.
- Lists are paginated: `{"data":[…],"current_page":1,"last_page":1,"total":n}`.
- A workflow read returns `rev`; send it back on writes you want to guard.
- Authenticated routes are throttled (`120/min` per user); the four work-creating writes (`execute`, `retry`, `replay`, `import`) are capped at `60/min`. `POST /assistant/messages` has its own bucket — `6/min` per user, `WORKLESS_ASSISTANT_RATE_LIMIT` — because one message runs an agent for 25 s to two minutes, so it must not share a write-sized counter. A `429` carries a `Retry-After` header.

## Route index

Every route under `/api`, one line each. Regenerate with
`cd backend && php artisan route:list --path=api`, and paste the table back:
`DocumentationTest` fails when a route is missing here, printing the missing
method and path.

| Method | Path |
|---|---|
| GET | `/api/analytics/summary` |
| GET | `/api/audit/{execution}` |
| GET | `/api/approvals` |
| GET | `/api/approvals/pending` |
| GET | `/api/assistant/messages` |
| POST | `/api/assistant/messages` |
| POST | `/api/assistant/messages/stream` |
| DELETE | `/api/assistant/messages` |
| GET | `/api/assistant/settings` |
| PUT | `/api/assistant/settings` |
| POST | `/api/assistant/settings/test` |
| DELETE | `/api/assistant/settings` |
| POST | `/api/approvals/{approvalRequest}/respond` |
| POST | `/api/auth/forgot-password` |
| POST | `/api/auth/login` |
| POST | `/api/auth/logout` |
| GET | `/api/auth/me` |
| POST | `/api/auth/register` |
| POST | `/api/auth/reset-password` |
| GET | `/api/executions` |
| GET | `/api/executions/{execution}` |
| GET | `/api/executions/{execution}/audit` |
| GET | `/api/executions/{execution}/audit.html` |
| POST | `/api/executions/{execution}/audit/share` |
| DELETE | `/api/executions/{execution}/audit/share` |
| POST | `/api/executions/{execution}/cancel` |
| GET | `/api/executions/{execution}/compare` |
| POST | `/api/executions/{execution}/replay` |
| POST | `/api/executions/{execution}/pin` |
| DELETE | `/api/executions/{execution}/pin` |
| POST | `/api/executions/{execution}/retry` |
| GET | `/api/steps/types` |
| GET | `/api/executions/{execution}/stream` |
| GET | `/api/integrations` |
| POST | `/api/integrations/{type}/connect` |
| GET | `/api/invitations` |
| POST | `/api/invitations` |
| GET | `/api/invitations/{token}` |
| POST | `/api/invitations/{token}/accept` |
| DELETE | `/api/invitations/{invitation}` |
| GET | `/api/metrics` |
| GET | `/api/members` |
| POST | `/api/members` |
| PATCH | `/api/members/{member}` |
| DELETE | `/api/members/{member}` |
| GET | `/api/keys` |
| POST | `/api/keys` |
| POST | `/api/keys/{key}/rotate` |
| DELETE | `/api/keys/{key}` |
| GET | `/api/queue/failed` |
| DELETE | `/api/queue/failed/{id}` |
| POST | `/api/queue/failed/{id}/retry` |
| GET | `/api/queue/stats` |
| GET | `/api/schedules` |
| POST | `/api/schedules` |
| DELETE | `/api/schedules/{schedule}` |
| GET | `/api/schedules/{schedule}` |
| PUT | `/api/schedules/{schedule}` |
| GET | `/api/templates` |
| POST | `/api/templates/{key}` |
| POST | `/api/webhook/{token}` |
| PATCH | `/api/webhooks/{webhookTrigger}` |
| DELETE | `/api/webhooks/{webhookTrigger}` |
| POST | `/api/webhooks/{webhookTrigger}/regenerate` |
| POST | `/api/webhooks/{webhookTrigger}/toggle` |
| PATCH | `/api/workspaces/{workspace}` |
| GET | `/api/workspaces` |
| POST | `/api/workspaces/{workspace}/switch` |
| GET | `/api/workflows` |
| POST | `/api/workflows` |
| POST | `/api/workflows/import` |
| DELETE | `/api/workflows/{workflow}` |
| GET | `/api/workflows/{workflow}` |
| PUT | `/api/workflows/{workflow}` |
| POST | `/api/workflows/{workflow}/clone` |
| POST | `/api/workflows/{workflow}/deploy` |
| POST | `/api/workflows/{workflow}/execute` |
| GET | `/api/workflows/{workflow}/executions` |
| GET | `/api/workflows/{workflow}/export` |
| GET | `/api/workflows/{workflow}/step-connections` |
| POST | `/api/workflows/{workflow}/step-connections` |
| DELETE | `/api/workflows/{workflow}/step-connections/{stepConnection}` |
| GET | `/api/workflows/{workflow}/steps` |
| POST | `/api/workflows/{workflow}/steps` |
| DELETE | `/api/workflows/{workflow}/steps/{step}` |
| GET | `/api/workflows/{workflow}/steps/{step}` |
| PUT | `/api/workflows/{workflow}/steps/{step}` |
| GET | `/api/workflows/{workflow}/versions` |
| GET | `/api/workflows/{workflow}/versions/{from}/diff/{to}` |
| GET | `/api/workflows/{workflow}/versions/{version}` |
| POST | `/api/workflows/{workflow}/versions/{version}/restore` |
| GET | `/api/workflows/{workflow}/webhooks` |
| POST | `/api/workflows/{workflow}/webhooks` |

