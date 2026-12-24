# Step reference

Every step is a node in the graph. A run executes them in dependency order; each one
receives the previous step's output as its **input** and returns an array that becomes
the next step's input.

**Interpolation.** Any string config value can reference the input with
`{{path.to.value}}` (dot path, as in `data_get()`) and `{{input}}` (the step's text: the
value of its `text` key when it has one, the whole input as JSON otherwise). Example:
`"url": "https://api.example.com/orders/{{id}}"`.

**Whitespace.** Framework middleware (`TrimStrings`) trims every string input, so a
config value keeps no leading or trailing space — `"prefix": "hello "` is stored as
`"hello"`. When a space matters, put it inside the value (`"hello world"`) or let
interpolation add the separator.

A step that returns `success: false` fails the run at that step — the execution keeps
the error and the attempt count, and can be retried from there. Steps with an `error`
port can route failures instead.

The types below ship with Workless — the ones `StepRunnerService` builds in. An instance
can add its own through configuration (see "Writing a new step type" at the end); those
are listed by `GET /api/steps/types` with `built_in: false` and appear in the builder's
palette under "Types de cette instance".

| Type | Alias | What it does | Needs |
|---|---|---|---|
| `http_request` | — | any HTTP call | `url` |
| `condition` | — | branch on a value | `field` |
| `delay` | — | pause the run | — |
| `email` | `email_send` | send a mail over SMTP | `to`, `body` |
| `mail_list` | — | read a page of messages over IMAP | `imap` integration |
| `mail_fetch` | — | read one message and its attachment list | `uid` |
| `slack_message` | — | post to a Slack webhook | webhook URL, `text` |
| `discord_message` | — | post to a Discord webhook | webhook URL, `content` |
| `telegram_message` | — | send via a bot | `bot_token`, `chat_id`, `text` |
| `whatsapp_message` | — | send via the Meta Cloud API or a self-hosted bridge | `to`, `text` |
| `transform` | — | reshape the input | `operation` |
| `error_handler` | — | catch a failure on the error port | — |
| `code` | — | run JavaScript (opt-in) | `code` |
| `approval` | — | pause for a human decision | — |
| `ai` | — | one model completion | `prompt` |
| `image` | — | text to image, written to a disk | `prompt` |
| `database_query` | — | read a workspace dataset | `dataset` |
| `sub_workflow` | — | run another workflow | `workflow_id` or `workflow` |
| `file_upload` | — | write a file to a disk | `path`, content |
| `loop` | — | iterate with a stop condition | — |
| `agent` | — | hand a task to an agent that has tools (opt-in) | `prompt` |

---

## Replays and side effects

Some steps leave the machine when they run: `email`, `slack_message`,
`discord_message`, `telegram_message`, `whatsapp_message`. A **replay**
(`POST /executions/{id}/replay`) runs the graph again, and the engine does not
send those twice.

- The claim is written **after a success**. A retry following a provider's
  refusal still sends; a replay of a run that succeeded does not.
- The key is `root execution : step : pass` — a loop body is one effect per pass,
  and a replay of a replay lands on the same root.
- A skipped step keeps `success: true` and adds `skipped: true` plus a `reason`
  naming the execution, the pass and the key. The run log says the same thing.
- `http_request` is **not** in that list: a GET is not a write and the engine
  cannot tell them apart. A replay re-issues it — point it at an idempotent
  endpoint, or keep the write in a step that declares its effect.

---

## `http_request`

| Key | Required | Default | Notes |
|---|---|---|---|
| `url` | **yes** | — | must be reachable from the **backend container**, not your browser |
| `method` | no | `GET` | |
| `headers` | no | `[]` | object |
| `body` | no | `null` | string or object |
| `timeout` | no | — | seconds, at most `WORKLESS_STEP_BUDGET` (540) — above that the worker is killed mid-request |

**Returns:** `status`, `headers`, `body`, `json` (decoded when the response is JSON),
`data` (the decoded body, or the raw body).

**Fails when:** cURL errors (`cURL error 7: Failed to connect…`), or the response is not
2xx — the error is `HTTP 404: <first 400 bytes of the body>`.

**Refused before sending:** a non-`http(s)` scheme, a host that is not a plain DNS name
(`2130706433`, `0x7f.0.0.1`, `127.0.0.1.`), a name that does not resolve, or a host that
resolves to a loopback, private (RFC1918), link-local (`169.254/16`), unique-local
(`fc00::/7`), CGNAT or `0.0.0.0` address — including the IPv4-mapped and NAT64 spellings
of one (`[::ffff:127.0.0.1]`). The addresses are checked after resolution and curl then
dials them, so the name is not resolved a second time; redirects come back as-is and are
never followed. `WORKLESS_HTTP_ALLOW_PRIVATE=true` lifts the address check; see README,
"Known limitations".

```json
{ "method": "GET", "url": "https://api.github.com/repos/{{owner}}/{{repo}}" }
```

---

## `condition`

Branches the graph: the step succeeds or fails depending on the test, and the two
outgoing ports (`success` / `error`) decide where the run continues.

| Key | Required | Default | Notes |
|---|---|---|---|
| `field` | **yes** | — | dot path into the input, e.g. `status` or `user.email` |
| `operator` | no | `equals` | see below |
| `value` | no | `null` | compared against the field |

**Operators:** `equals` (`==`), `not_equals` (`!=`), `gt` (`>`), `gte` (`>=`),
`lt` (`<`), `lte` (`<=`), `contains`, `not_contains`, `starts_with`, `ends_with`,
`is_empty`, `is_not_empty`, `in_array`, `not_in_array`. An unknown operator is `false`,
never a silent pass.

**Returns:** `result` (the boolean), `field`, `operator`, `expected`, `actual`.

```json
{ "field": "status", "operator": "equals", "value": 200 }
```

---

## `delay`

| Key | Required | Default |
|---|---|---|
| `delay_seconds` | no | `0` |

Up to `WORKLESS_DELAY_INLINE` (30 s by default) the worker really sleeps: a few
seconds are cheaper than a queue round trip. Above that the run is **parked**: the
step is written as `pending` with its wake time, the resume cursor points at it,
and a new dispatcher job is queued for that moment — a one-hour delay costs a row
and a delayed job, not an hour of a worker. The wait lives in the database, so a
worker restart in between changes nothing; if a worker wakes early, the remainder
goes back to the queue.

**Returns:** `delayed_seconds`, plus `waited_seconds` and `detached: true` when
the run was parked.

The only limit is `WORKLESS_DELAY_MAX` (30 days by default): a delay of ten years
is a typo, and a typo should not sit in a queue for a decade. The API answers
422, `workless:validate` reports it.

---

## `email` / `email_send`

Sends mail through the workspace's `smtp` integration when one is connected; otherwise
through the application mailer. Both exist so old workflows keep working.

| Key | Required | Default |
|---|---|---|
| `to` | **yes** | — |
| `subject` | no | `No Subject` |
| `body` | **yes** | — |
| `attach` | no | — | **inside `storage/app`**: a file the engine produced (the `image` step returns `absolute_path`). A path outside that root — `/proc/self/environ`, a log, another workspace's output — is refused, and a filled-in path that does not exist fails the step instead of sending without it |
| `from_address`, `from_name` | no | — |
| `host`, `port`, `username`, `password`, `encryption` | no | `587`, `tls` | only used when no `smtp` integration is connected |

An SMTP `host` that resolves to a private or reserved address is refused unless the instance
sets `WORKLESS_HTTP_ALLOW_PRIVATE=true`: a member's field does not become a probe of the
worker's own network.

**Returns:** `to`, `subject`, `body`, `attached` (path or `null`).

---

## `mail_list`

Reads a page of a mailbox through the workspace's `imap` integration. Headers and an
excerpt by default — opening a message is `mail_fetch`'s job.

Ports and servers are the integration's: `host`, `port` (993), `username`, `password`,
`encryption` (`ssl`, `starttls`, `none`). The same app password that sends mail reads it;
nothing here needs OAuth.

**The target is checked, like `http_request`.** A workflow author is a member, not an
operator, so a private, loopback, link-local or CGNAT address is refused unless the
instance sets `WORKLESS_HTTP_ALLOW_PRIVATE=true` — the same flag, for the same
intention; an instance allowed to reach its LAN is allowed over any protocol. The
check happens before the client connects, and the client then resolves again on its
own: the window between the two is real and is not papered over — this is a refusal
of the obvious targets, not a pin like the one `http_request` uses with
`CURLOPT_RESOLVE`.

**`encryption: none` is only for a private or loopback mailbox.** It sends the
password in clear; towards anything else the step refuses and names the field. That
rule does not follow the opt-in above, on purpose.

| Key | Required | Default |
|---|---|---|
| `folder` | no | `INBOX` |
| `limit` | no | `10` (capped at 50) |
| `page` | no | `1` |
| `unseen` | no | `false` — unread only |
| `from` | no | — | substring match, sent as `FROM "..."` |
| `subject` | no | — | substring match, sent as `SUBJECT "..."` |
| `since` | no | ISO date or a phrase (`7 days ago`) |
| `excerpt` | no | `true` — `false` fetches headers only, no body on the wire |
| `mark_seen` | no | `false` — reading changes nothing in the mailbox |
| `timeout` | no | `15` | seconds, at most `WORKLESS_STEP_BUDGET` (540) — above that the worker is killed mid-call |

**Returns:** `messages` (each with `uid`, `subject`, `from {name, address}`, `date`,
`seen`, `excerpt`), `count`, `page`, `limit`. Newest first.

---

## `mail_fetch`

One message, by `uid` — the one `mail_list` just gave you
(`{{steps.<id>.messages.0.uid}}`).

| Key | Required | Default |
|---|---|---|
| `uid` | **yes** | — |
| `folder` | no | `INBOX` |
| `mark_seen` | no | `false` |
| `timeout` | no | `15` | seconds, at most `WORKLESS_STEP_BUDGET` (540) — above that the worker is killed mid-call |

**Returns:** `uid`, `subject`, `from`, `to`, `date`, `message_id`, `text` (capped at
200 000 characters, with `truncated: true` when it hit the ceiling) and `attachments` as
**metadata only** — `name`, `size`, `type`. The attachment bytes never enter the run: a
run is stored, replayed and read again, and a 20 MB PDF has no business in one.

Both steps refuse when no `imap` integration is connected, and the error names the fields
to fill — same shape as the disabled `code` step.

---

## `slack_message`

| Key | Required | Default |
|---|---|---|
| `webhook_url` (or `url`) | **yes** | — |
| `text` (or `message`) | **yes** | — |
| `blocks` | no | — Slack Block Kit array |
| `mrkdwn` | no | — |
| `timeout` | no | `15` | seconds, at most `WORKLESS_STEP_BUDGET` (540) — above that the worker is killed mid-call |

**Returns:** `status`, `text`, `response`.

**Fails when:** Slack answers non-2xx — the error carries Slack's own message, e.g.
`Slack returned HTTP 404: no_team` (a webhook URL from another workspace).

---

## `discord_message`

| Key | Required | Default |
|---|---|---|
| `webhook_url` (or `url`) | **yes** | — |
| `content` (or `message`) | **yes** | — |
| `embeds` | no | — |
| `timeout` | no | `15` | seconds, at most `WORKLESS_STEP_BUDGET` (540) — above that the worker is killed mid-call |

**Returns:** `status`, `message_id`, `channel_id`, `content`.

---

## `telegram_message`

| Key | Required | Default |
|---|---|---|
| `bot_token` | **yes** | — |
| `chat_id` | **yes** | — |
| `text` (or `message`) | **yes** | — |
| `parse_mode` | no | — `Markdown` / `HTML` |
| `disable_web_page_preview` | no | — |
| `timeout` | no | `15` | seconds, at most `WORKLESS_STEP_BUDGET` (540) — above that the worker is killed mid-call |

**Returns:** `message_id`, `chat_id`, `text`, `description` on failure.

---

## `whatsapp_message`

Sends a WhatsApp message. Two transports, two different trades:

- **`cloud`** — Meta's official WhatsApp Cloud API. Stable, free inside its conversation
  allowance, but it needs a Meta app, a business number and a token. Free-form text only
  reaches someone who wrote to you in the **last 24 hours**; past that window you must send
  an approved **template** (`mode: template`).
- **`bridge`** — posts to a small HTTP gateway you host (whatsmeow, a Baileys service, your
  own) at `POST {base_url}/message` with `{to, text}`. No Meta account and no key, but it is
  an **unofficial** client: WhatsApp can restrict the number that uses it. That decision
  belongs to whoever runs the bridge.

**Our default is `bridge`.** Workless is self-hosted, and the Cloud API asks every member
for a Meta Business app, a number that is not already on WhatsApp, and template approval —
a wall for a homelab. The bridge only asks for a URL. `cloud` stays fully supported: set
`provider: cloud` on the step.

| Key | Required | Default |
|---|---|---|
| `to` | **yes** | — E.164 without the plus (`22890000000`); may be interpolated (`{{phone}}`) |
**The bridge URL is checked** like any other target: a private or loopback `base_url`
is refused unless the instance sets `WORKLESS_HTTP_ALLOW_PRIVATE=true` — a bridge next
to the app is exactly that case.

| `provider` | no | `bridge` — `cloud` |
| `phone_number_id`, `token` | `cloud` | — (or `WHATSAPP_TOKEN`) |
| `base_url`, `secret` | `bridge` | — (`secret` optional, sent as `Bearer`) |
| `mode` | no | `text` — `template` (cloud only) |
| `text` | `mode=text` | — |
| `template_name`, `language`, `template_params` | `mode=template` | `en`; params comma-separated, interpolated |
| `timeout` | no | `20` |

**Returns:** `channel` (`whatsapp`), `provider`, `mode`, `to`, `message_id`.

A bridge has no template registry, so `mode=template` is refused with an explanation rather
than sending a name nobody reads.

---

## `transform`

Reshapes the input without touching the network.

| Key | Required | Default | Notes |
|---|---|---|---|
| `operation` | no | `json_path` | see below |
| `source_field` (or `field`) | depends | — | dot path read from the input |

**Operations:**

| `operation` | Behaviour | Extra keys |
|---|---|---|
| `json_path` | read `source_field` from the input | — |
| `concat` | join several fields | `fields` (array), `separator` |
| `format` | fill a template with `{{key}}` from the input | `template` |
| `upper` / `lower` / `trim` | string transform of `source_field` | — |
| `prefix_suffix` | wrap `source_field` | `prefix`, `suffix` |

**Returns:** `result`, `operation`.

---

## `error_handler`

Placed on the **error port** of a step. It receives the failure instead of the run
stopping.

**Returns:** `caught_error`, `error_message`, `error_step`, `error_step_type`,
`handled_at` — everything you need to notify someone without reading logs.

---

## `code`

Runs JavaScript in a `node:vm` context. **Off by default** (`WORKLESS_CODE_STEP_ENABLED=true`)
and never a boundary on its own: in the compose stack the code is sent to the **`sandbox`
service** (`WORKLESS_SANDBOX_URL`, default `http://sandbox:3000`) — a Node container on an
`internal` network (no route out), read-only root, `cap_drop: ALL`, 128 MB / 0.5 CPU /
128 pids, 256 KB body cap, 30 s timeout. Without that service the step is **refused**;
accepting the bundled vm script on the worker — which shares its filesystem and network —
takes `WORKLESS_CODE_STEP_VM_FALLBACK=true`.

| Key | Required | Default |
|---|---|---|
| `code` | **yes** | — |
| `timeout` | no | `5000` ms (capped at 30000) |

**Returns:** the value the script returned as `data`, and `duration_ms`.

**Fails when:** the instance has the step disabled — the message says
`The code step is disabled on this instance. Set WORKLESS_CODE_STEP_ENABLED=true…`, the
same pattern as an unconfigured integration — or the sandbox is unreachable
(`The code sandbox is unreachable at …`) or answered an error (`The code sandbox answered
HTTP 500.`).

---

## `approval`

Pauses the execution and waits for a human. The run appears in the approvals page; the
answer resumes it. An unanswered request expires after `WORKLESS_APPROVAL_TTL_HOURS` (72):
`workless:reap` fails the run with the reason and rings its failure webhook, and answering
the request after the deadline is refused.

| Key | Required | Default |
|---|---|---|
| `message` | no | `Do you approve this action?` |
| `approval_options` | no | `["approve", …]` |

**Returns:** `approval_required`, `approval_message`, `options`, `input_snapshot`.

---

## `ai`

One model completion. A key stored on the workspace's Integrations page wins over
`api_key` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`.

| Key | Required | Default |
|---|---|---|
| `prompt` | **yes** | `''` |
| `provider` | no | `openai` — `anthropic`, `gemini`, `ollama`, `custom` |
| `model` | no | provider default |
| `system` | no | — |
| `api_key`, `base_url`, `max_tokens`, `temperature`, `timeout` | no | — |

`timeout` defaults to `180` s and is capped by the step budget (`WORKLESS_STEP_BUDGET`, 540 s):
above that the worker is killed mid-call.

`base_url` goes through the same target guard as `http_request`: a private or reserved
endpoint is refused unless the instance sets `WORKLESS_HTTP_ALLOW_PRIVATE=true`.

**Returns:** `response`, `provider`, `model`, `usage` (`prompt_tokens` / `completion_tokens`
/ `total_tokens`).

### Plugging your own model

`custom` is the provider to pick for a model you host. It speaks the OpenAI
`/chat/completions` shape, so it works with LM Studio, vLLM, llama.cpp's server, Ollama on
another machine, or a gateway:

| | |
|---|---|
| `provider` | `custom` |
| `base_url` | `http://host.docker.internal:11434/v1` — from a container, the host is `host.docker.internal`, not `localhost` |
| `model` | the exact name the server answers, e.g. `qwen3:8b`, `deepseek-v4.1`, `llama3.2` |
| `api_key` | empty for a local server; any value the gateway expects otherwise |

Ollama is also a first-class provider (`provider: ollama`), which defaults to
`http://localhost:11434/v1` and appends `/v1` if you omit it.

`gemini` is Google's OpenAI-compatible endpoint — same `/chat/completions` dialect, a
Bearer key, the default model `gemini-2.5-flash`, and `GEMINI_API_KEY` when no key is set
on the step or the workspace's Integrations page.

---

## `image`

Text to image. Writes the PNG to a disk declared in `config/filesystems.php` (never an
adapter the step invents) under `workless/images/`, and returns both the path relative to
the disk and the absolute one — so the next step can attach it or link to it.

Local first: `a1111` talks to Stable Diffusion WebUI, needs no key, and is the default.

**The target is checked.** `base_url` — including the loopback default of `a1111` — goes
through the same address rule as `http_request`, and so does the URL a provider returns
for the image: a compatible endpoint can answer anything, the instance's metadata
service included. A local Stable Diffusion is a private target by definition, so an
instance that talks to its own machine sets `WORKLESS_HTTP_ALLOW_PRIVATE=true`; that is
what the flag is for.

| Key | Required | Default |
|---|---|---|
| `prompt` | **yes** | — (usually `{{response}}` from the step before) |
| `provider` | no | `a1111` — `openai` (`/v1/images/generations`), `custom` (same call on your own `base_url`) |
| `base_url` | `custom` only | `http://127.0.0.1:7860` for a1111, `api.openai.com/v1` for openai |
| `api_key` | no | — (or `OPENAI_API_KEY`); unused by a1111 |
| `model` | no | `gpt-image-1` for openai; ignored by a1111 |
| `negative_prompt`, `steps`, `cfg_scale`, `seed` | no | a1111 only (`25`, `7`, `-1`) |
| `size` | no | `512x512` — `256x256`, `512x512`, `768x768`, `1024x1024` |
| `disk` | no | `local` |
| `timeout` | no | `120` |

**Returns:** `provider`, `model`, `prompt`, `disk`, `path`, `absolute_path`, `bytes`,
`width`, `height`, `mime`.

From a container, a WebUI running on the host is `http://host.docker.internal:7860`, and
the WebUI must be started with `--api` (or `--nowebui`) for `/sdapi/v1/txt2img` to answer.

---

## `database_query`

Reads one of the engine's **datasets**, scoped to the workspace of the run.

| Key | Required | Default | Notes |
|---|---|---|---|
| `dataset` | **yes** | — | `executions`, `workflows` or `steps` |
| `limit` | no | `100` | hard cap 1000, `truncated` is set beyond it |
| `connection` | no | the engine's | a dataset cannot point at another database |

**Why not SQL.** The step used to run whatever `SELECT` the config carried — wrapped
so it could not write, which said nothing about *whose* rows. A member of one
workspace could `select * from executions` and read every tenant's runs, including
`input_data` (#58). The runner now builds the query and injects the workspace,
so no config can name another tenant's rows. Every column a dataset exposes is
already returned by the API for that workspace; nothing secret is in one.

**Free SQL (single-tenant instances only).** `WORKLESS_DATABASE_RAW_QUERY=true`
re-enables `query`/`sql` with the old validator: `SELECT`/`WITH` only, no
`INSERT`/`UPDATE`/`DELETE`/DDL/`SELECT … INTO`/stacked statements. It reads the
whole database — every workspace — and exists for the instance where there is only
one. Steps migrated from an older version keep their `query` and start failing
with a message naming both ways out.

**Returns:** `dataset`, `rows`, `row_count`, `truncated`, `limit`, `duration_ms`.

---

## `sub_workflow`

Starts another workflow and returns **immediately** — composition, not a call.

| Key | Required | Default |
|---|---|---|
| `workflow_id` | one of the two | — |
| `workflow` | one of the two | — exact workflow name |
| `include_input` | no | `true` |
| `max_depth` | no | 3 — guards runaway recursion |

**It does not wait.** The step succeeds as soon as the child run is queued: its
output carries the child's `execution_id`, not its result. A later step cannot read
what the child produced — that needs a webhook, a schedule or a polling step — and
`{{steps.<sub>.data.status}}` is always empty. The two runs stay linked: the child
has `triggered_by: sub_workflow`, and the audit pack of either one names the other.

**Returns:** `workflow_id`, `workflow_name`, `execution_id`, `depth`.

**Refused:** a workflow from another workspace answers exactly like an unknown id,
and an ambiguous name is refused rather than guessed.

**Fails when:** the workflow is not found (`Sub-workflow not found. Provide
workflow_id or an exact workflow name.`), or when the target is not deployed.

---

## `file_upload`

Writes a file to a Laravel filesystem disk.

| Key | Required | Default |
|---|---|---|
| `disk` | no | `local` |
| `path` | **yes** | — |
| `filename` | no | derived |
| `content` / `base64` / `raw` | one of them | — |
| `visibility` | no | disk default |

**Returns:** `path`, `bytes`, `disk`, `url` when the disk is public.

---

## `loop`

Re-runs the downstream branch until a condition holds or `max_iterations` is reached
(clamped to 1–50). The dispatcher keeps the counter through `_loop_iteration`.

| Key | Required | Default |
|---|---|---|
| `max_iterations` | no | `3` |
| `condition_field` | no | — |
| `condition_operator` | no | — same operators as `condition` |
| `condition_value` | no | — |

**Returns:** `loop_complete`, `_loop_iteration`, `_loop_total`, `_loop_exit_reason`.

---

## `agent`

Hands a task to an **agent** — something with tools, not a completion. Off by default:
an agent runs commands and reads files on the worker machine. See `docs/agent-integration.md` for
the reasoning and for adding a second agent.

| Key | Required | Default | Notes |
|---|---|---|---|
| `prompt` | **yes** | — | the task, as text |
| `provider` | no | `hermes` | `hermes` (CLI), `claude_code` (CLI) or `openai-compatible` (HTTP) |
| `transport` | no | `cli` | only meaningful for `hermes` |
| `model` | no | provider default | |
| `toolsets` | no | — | CLI transport, e.g. `web,terminal` |
| `cwd` | no | app root | working directory of the agent |
| `base_url` | **http only** | — | e.g. `http://127.0.0.1:8765/v1`; a private address needs `WORKLESS_HTTP_ALLOW_PRIVATE=true` |
| `api_key` | no | `WORKLESS_AGENT_API_KEY` | http transport |
| `timeout` | no | `120` | seconds, then the process is killed; at most `WORKLESS_STEP_BUDGET` (540) |

**Returns:** `text`, `transport`, and for the CLI `exit_code`, `stderr`.

**Fails when:** the instance has it disabled
(`The agent step is disabled on this instance. Set WORKLESS_AGENT_ENABLED=true…`), the
prompt is empty, the binary is missing, the process exits non-zero (the message carries
its code and the first bytes of stderr), or the timeout is reached.

**Does not:** pass any flag from the config to the agent, or inherit the backend's
environment. Both are deliberate — see `docs/agent-integration.md`.

```json
{ "prompt": "List today's failed executions and summarise their errors.", "timeout": 180 }
```

---

## Writing a new step type

1. Implement `App\Services\StepRunner\StepRunnerInterface` —
   `run(array $input, array $config): array`.
2. Return `['success' => bool, ...]`; put anything the next step needs at the top level.
3. Use `InterpolatesInput` for `{{…}}` support, and `IntegrationResolver` to read the
   workspace's credentials instead of hardcoding a key.

Then register it, without touching the engine:

```php
// config/workless.php
'steps' => ['my_type' => App\Steps\MyRunner::class],
```

or, for a container, in the environment:

```bash
WORKLESS_STEPS='{"my_type":"App\\Steps\\MyRunner"}'
```

The class is resolved through the container, so it may declare constructor
dependencies. Registering an existing key **replaces** that type for this instance. A
class that does not implement the interface fails at boot, with the type and the class
in the message — not at the first run.

`GET /api/steps/types` lists what the instance can execute, flags the configured ones
with `built_in: false`, and carries the form schema of every runner that declares one.

**In the builder**, a configured type appears in the palette under *Types de cette
instance* and drags onto the canvas like a built-in step; on the canvas it is drawn as
a generic card (dashed border, its type in small caps).

Its config panel is generated from what the runner declares: implement
`DescribesConfig` (`describe()` → key, label, type, required, placeholder, help,
options) and the panel renders the same widgets a native step gets, with the schema
normalised **server-side** — a field without a key is dropped, an unknown widget
becomes `text`, and a `select` with no valid option becomes `text` too, because an
empty list looks usable and accepts nothing. A runner with no schema is edited as raw
JSON, which is the deliberate default: guessing a form is how a field ends up writing
`content` into a runner that reads `text`.
