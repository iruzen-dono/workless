# Security

## Reporting

Open a private advisory on GitHub
(<https://github.com/iruzen-dono/workless/security/advisories/new>) or email the
maintainer listed on the GitHub profile. Please do not open a public issue for a
vulnerability.

Expect an answer within a few days. If the report is valid, the fix and an
advisory are published together.

## Scope

Anything that lets one workspace read or act on another workspace's data, that
leaks a credential, or that escapes the code step's sandbox is in scope.

## What is already enforced

| Area | Control |
|---|---|
| Multi-tenancy | Every query is scoped through `SetCurrentWorkspace`; a cross-workspace id returns 404, not 403 |
| Roles | `EnsureRole` (`role:admin`) guards destructive, credential and queue operations, and **answering an approval gate**; a member gets 403 |
| Abuse | Login 5/min per email + IP, registration 10/h per IP, authenticated API 120/min, work-creating writes 60/min, Assistant messages 6/min, public webhooks 60/min per token + IP |
| Webhooks | `X-Workless-Signature` (HMAC-SHA256) compared in constant time; `Idempotency-Key` prevents replays |
| Credentials | `integrations.config_encrypted` is encrypted with `APP_KEY` and never serialised |
| SQL step | The step writes no SQL: it picks one of three declared datasets (`executions`, `workflows`, `steps`) and the runner injects the workspace. Raw SQL (`WORKLESS_DATABASE_RAW_QUERY=true`) still admits `SELECT`/`WITH` only; DML, DDL, `SELECT INTO` and stacked statements are refused before the database is touched |
| Workflow targets (SSRF) | Every step that opens an outgoing connection judges its target through `TargetAddress` (shared with `HttpTargetGuard`): `http_request`, the bridge of `whatsapp_message`, the `base_url` of `image` **and the image URL that provider returns**, and the IMAP host of `mail_list`/`mail_fetch`. Loopback, private, link-local, CGNAT, multicast and names that do not resolve are refused unless `WORKLESS_HTTP_ALLOW_PRIVATE=true`. `http_request` pins the checked addresses (`CURLOPT_RESOLVE`), so a redirect or a resolver answering twice cannot walk through the gap; the steps that open their own socket check before connecting, and that residual window (TOCTOU) is written down rather than papered over. `encryption: none` on a mailbox is only accepted for a private or loopback host |
| Share links | `GET /audit/{execution}` carries an expiry and an HMAC signature; revocation clears the run's share secret, so every link minted for it stops working at once |
| Off by default | The `code` step (`node:vm` is not a security boundary), the `agent` step and the Assistant (an agent runs commands), and raw SQL |
| File step | Writes only inside a configured disk, path traversal refused |
| Sub-workflows | Recursion guard `_workflow_depth` (default 3) |
| API errors | JSON on every `/api/*` path, so nothing falls back to an HTML stack trace |

## Known weak points (not vulnerabilities, but be aware)

- The `code` step runs JavaScript in a Node `vm` — process-level isolation, not a
  container. Do not use it for untrusted code from third parties.
- A leaked webhook token can still drive its workflow up to the throttle (60/min)
  until the owner rotates the secret.
