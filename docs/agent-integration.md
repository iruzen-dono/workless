# Calling an agent from a workflow

The `ai` step asks a model for text. The `agent` step hands a **task** to something
that has tools: it reads files, runs commands, browses. That difference is why the
second one is off by default, and why its contract is narrow.

This document is the seam. Hermes is the first agent to plug in; the shape is chosen so
a second and a third do not require touching the engine.

## Two transports, because there are two real deployments

| Transport | How | Fits |
|---|---|---|
| `cli` | runs `hermes -z "<prompt>"` on the machine running the worker — or `claude -p "<prompt>"` for `provider: claude_code` | a VM or a workstation where the agent is installed |
| `http` | `POST {base_url}/chat/completions` with a bearer token | containers, remote agents, anything OpenAI-compatible |

`cli` is the one that gives an agent its tools; `http` is the one that works from the
default Docker image, where no `hermes` binary exists. `hermes proxy` exposes exactly
that HTTP shape, which is why the second transport costs almost nothing to support.

Config, minimal:

```json
{
  "provider": "hermes",
  "prompt": "Summarise today's failed runs and post them to Slack.",
  "timeout": 120
}
```

```json
{
  "provider": "openai-compatible",
  "base_url": "http://host.docker.internal:8765/v1",
  "api_key": "…",
  "model": "hermes",
  "prompt": "…"
}
```

Configured once for the instance:

```bash
WORKLESS_AGENT_ENABLED=true
WORKLESS_AGENT_BINARY=hermes          # or a path, or "php wrapper.php"
WORKLESS_AGENT_TIMEOUT=120
WORKLESS_AGENT_API_KEY=…              # http transport only
```

## What the step guarantees

- **Off by default.** `WORKLESS_AGENT_ENABLED=false` and the step refuses with a message
  that says why, the same way the `code` step does.
- **The prompt is an argv entry, never a shell string.** A prompt containing `; rm -rf`
  reaches the agent as text.
- **No flag passes through from the workflow.** The config accepts `model`, `toolsets`,
  `cwd`, `timeout` — nothing else. A workflow cannot ask for `--yolo` or
  `--accept-hooks`; those stay an operator decision.
- **The child gets a stripped environment** (`PATH`, `HOME`, `USERPROFILE`, `SystemRoot`,
  `TMP`, `TEMP`, `LANG`). The backend's API keys are not inherited by whatever the agent
  spawns.
- **A timeout kills the process.** A run does not hang because an agent went quiet.

## The Assistant section

`/dashboard/assistant` is the same agent, reached from the dashboard instead of from a
workflow. It shares `AgentClient`, so it inherits every guarantee above; what differs is
the prompt and the risk:

- the prompt is built server-side (`AssistantService::prompt`) and carries the workspace,
  its workflows, the last five executions and the previous turns. The page never composes
  it, so the interface can change without changing what the agent knows;
- it is **read-only**, and the prompt says so. Acting from the conversation is a later
  step, with its own confirmation design — an agent that says "done" without a tool call
  is worse than one that says it cannot;
- the conversation is stored per workspace and per user, so two members of the same team
  do not read each other's questions;
- `WORKLESS_ASSISTANT_ENABLED` is separate from `WORKLESS_AGENT_ENABLED`: a workflow
  starting an agent and a human talking to one are not the same risk.

### Choosing the Assistant's engine (per workspace)

The instance configuration above is the default. Each workspace can save its own answer
from the dashboard — the **Moteur** button on `/dashboard/assistant` — stored in
`assistant_settings`:

| `backend` | What answers | Needs |
|---|---|---|
| `env` | the instance (`WORKLESS_AGENT_*`) — the default | `WORKLESS_AGENT_ENABLED` |
| `agent` | Hermes or Claude Code CLI (`kind: hermes` / `claude_code`, your own binary path), or an HTTP bridge (`kind: http`, `base_url`, optional key) | `WORKLESS_AGENT_ENABLED` |
| `api` | a provider called directly with a key: Claude (`anthropic`), GPT (`openai`), Gemini (`gemini`), or any OpenAI-compatible endpoint (`custom` + `base_url`) | nothing else |

`WORKLESS_ASSISTANT_ENABLED` stays the instance's master switch. A workspace that saved a
provider key answers without `WORKLESS_AGENT_ENABLED`: nothing runs on this host to reply.
The settings are written by admins only and readable by members; the key is encrypted at
rest and write-only — the API answers `has_api_key`, never the value, and an empty field
on save keeps the stored key. An agent's HTTP `base_url` goes through the same target
guard as the `ai` step: a private address needs `WORKLESS_HTTP_ALLOW_PRIVATE=true`.

The **Tester** button in the Moteur panel does not save: it posts the same payload to
`POST /api/assistant/settings/test`, sends one short prompt through the transport the form
describes, and answers `{ok, latency_ms, transport, reply | error}` — the refusal you would
otherwise discover on the first real question. Same blank-key rule as the save, admin only.

## Reaching an agent from a container

The image has no `hermes` binary. `backend/scripts/hermes-bridge.mjs` runs on the host and
exposes the agent as `/v1/chat/completions`, which is exactly what the `http` transport
expects:

```bash
node backend/scripts/hermes-bridge.mjs --port 8645        # host
WORKLESS_AGENT_PROVIDER=openai-compatible
WORKLESS_AGENT_BASE_URL=http://host.docker.internal:8645/v1
```

The bridge is the smallest honest thing that works: Node stdlib only, one agent at a time
(the machine has one CPU budget), the prompt as an argv entry, a stripped environment, a
timeout that kills. It returns the standard `chat.completion` shape so nothing in Workless
needs to know it is not talking to a vendor.

Known limits, on purpose: no streaming (`stream: true` is ignored, the call returns when
the agent is done), no token usage (zeros — the bridge does not count), and no
per-request model selection: `hermes -z` uses the agent's configured model.

## Acting: the action block

`hermes -z` returns text, not function calls, so the contract lives in the text: the
agent ends its answer with one fenced block, and Workless executes it.

````
```workless
{"action":"run_workflow","workflow_id":2}
```
````

What makes it safe enough to ship:

- **a closed list** — `run_workflow`, `cancel_execution`, `set_workflow_status`; anything
  else is refused by name;
- **workspace scoping** — every id is resolved inside the current workspace, so an id from
  another one is `not_found`, not a guess;
- **the real outcome is stored** — the conversation shows the execution id or the refusal,
  never what the agent claimed;
- **the example in the prompt uses id `0`** — a model that parrots its instructions asks
  for a workflow that cannot exist, and nothing runs;
- **the block is stripped from the answer** — the page never shows raw JSON as prose.

`WORKLESS_ASSISTANT_ACTIONS=false` turns it off and keeps the refusal visible (an action
turn saying it is disabled), rather than silently dropping the request.

## Adding another agent

Answer three questions, then write a transport — not a step type.

1. **How do I invoke it?** A command with a prompt argument, or an HTTP endpoint. If it
   speaks OpenAI-compatible chat completions, the `http` transport already covers it; add
   a provider name, not code.
2. **What does it need that this instance already has?** A binary on the worker, a URL, a
   token. Anything else is a new configuration key, stated in `docs/steps.md`.
3. **What can it reach?** If the answer is "the host", it belongs behind
   `WORKLESS_AGENT_ENABLED` and a container or a dedicated user, not in the worker
   process with the database credentials.

The output contract is the same for every agent: `{success, text, transport}` plus
`exit_code` and `stderr` for the CLI transport. A workflow reads `text` and does not care
which agent produced it — that is the point of the seam.

## Deliberately missing

Stated here rather than discovered later:

- **no per-workspace tool allowlist** — an agent started by a workflow sees what the
  worker sees;
- **no cost accounting** — tokens are the agent's business, not the engine's;
- **no streaming** — the step returns when the agent is done, and the execution shows a
  duration, not a live transcript;
- **no cancellation mid-run** — cancelling an execution stops scheduling steps, not a
  process already running (`workless:run --wait` returns, the agent finishes);
- **no isolation** — the agent is not sandboxed. Run the worker in a container, or point
  the step at a remote agent over HTTP.
