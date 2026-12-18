# Recipes

Three workflows written for a purpose, shipped as files you can import as-is.
The in-app gallery (`POST /api/templates/{key}`) covers the starter cases; these
are the ones you copy, edit and keep, with the credentials each of them expects.

Import one through the API or the builder's **Importer** button:

```bash
curl -s -X POST localhost:8000/api/workflows/import \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  --data-binary @docs/recipes/hourly-uptime-probe.json
```

`RecipeTest` imports every file in `docs/recipes/` and asserts the graph it
creates, so a recipe that stops matching the importer fails the suite instead of
rotting in the docs.

## 1. Hourly uptime probe — [`hourly-uptime-probe.json`](./recipes/hourly-uptime-probe.json)

`schedule` → `http_request` → `condition` → `slack_message`

Every hour, calls one URL. If the status is **400 or worse**, posts the status and
the body to Slack. The `condition` step compares `status` and the edge to Slack
carries the expression `{"field":"result","operator":"equals","value":true}`, so
the alert only runs when the comparison is true.

**Credentials:** a Slack integration (`POST /api/integrations/slack/connect`) — or
paste `webhook_url` on the step. A `Schedule` row on the workflow, otherwise the
schedule step never fires.
**Edit first:** `https://example.com/health` in the `http_request` config.

## 2. Human in the loop — [`human-in-the-loop.json`](./recipes/human-in-the-loop.json)

`webhook` → `ai` → `approval` → `http_request`

A webhook receives a request, a model classifies it (`bug` / `billing` / `other`),
a human approves, and only then is the ticket created on the internal API. This is
the shape that makes `approval` worth having: the run pauses as `running` until
someone answers on the Approvals page, and the HTTP call never happens on a
reject.

**Credentials:** an `openai` or `anthropic` integration for the AI step, or
`api_key` on the step. A `WebhookTrigger` row (the builder's webhook panel
creates one) to get the token and the HMAC secret.
**Edit first:** the URL `https://internal.example.com/tickets`.

## 3. Nightly export — [`nightly-export.json`](./recipes/nightly-export.json)

`schedule` → `database_query` → `transform` → `file_upload`

Reads the last executions through the `executions` **dataset** — the runner builds
the query and scopes it to the workspace that owns the run, so the recipe cannot
reach another tenant's rows by editing a SQL string. It selects the `rows` array
and writes the payload to the `s3` disk.

**Credentials:** an `s3` disk in `backend/config/filesystems.php` (the step never
invents an adapter). A `Schedule` row for the trigger.
**Edit first:** the SQL, the bucket and the disk name.

## What the files look like

The importer accepts exactly:

```json
{
  "name": "…",
  "description": "…",
  "tags": ["…"],
  "steps": [
    { "step_type": "http_request", "label": "Probe", "config": { "url": "…" }, "position_x": 0, "position_y": 0 }
  ],
  "connections": [
    { "source_step_index": 0, "target_step_index": 1, "type": "success" }
  ]
}
```

Indexes are positions in `steps`, not ids. `type` is `success` (default) or
`error`; `condition_expression` gates an edge on the previous step's result and reads the
same operators as the `condition` step (`>=`, `contains`, `is_empty`, …; an operator it
does not know is false).
`step_type` must be one the runner registry knows — `import` answers 422
otherwise, and nothing is written.
