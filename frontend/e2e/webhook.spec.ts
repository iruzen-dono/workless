import { test, expect, request as playwrightRequest } from "@playwright/test";
import { createHmac } from "node:crypto";

const API = "http://127.0.0.1:8001";

/**
 * The webhook is the only entry point that has no client in front of it: a
 * third party POSTs, the engine runs. It is covered at the PHPUnit level, but
 * never end to end — a signature that checks out in a unit test with a fake
 * request can still be wrong against `php artisan serve`, because the signature
 * is computed over the *raw* body and a re-serialised payload hashes
 * differently.
 *
 * So this spec signs with Node's own crypto and talks to the real server.
 */
test("a signed webhook starts a run, an unsigned one is refused", async () => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `wh-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "Webhook",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Webhook workspace",
    },
  });
  expect(register.status()).toBe(201);

  const token: string = (await register.json()).data.token;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const workflowId: number = (
    await (await api.post("/api/workflows", { headers: auth, data: { name: "Webhook probe" } })).json()
  ).data.id;

  await api.post(`/api/workflows/${workflowId}/steps`, {
    headers: auth,
    data: { label: "Echo", step_type: "delay", config: { seconds: 0 } },
  });

  const trigger = (
    await (await api.post(`/api/workflows/${workflowId}/webhooks`, { headers: auth, data: {} })).json()
  ).data;

  expect(trigger.token, "a fresh endpoint is usable immediately").toBeTruthy();

  const secret = "e2e-webhook-secret-0123456789";
  await api.patch(`/api/webhooks/${trigger.id}`, { headers: auth, data: { secret } }).then((r) => expect(r.ok()).toBeTruthy());

  // The exact bytes the server will hash: one string, sent as-is.
  const body = JSON.stringify({ amount: 42, source: "e2e" });
  const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

  // Unsigned, the endpoint has a secret now: 401.
  const refused = await api.post(`/api/webhook/${trigger.token}`, {
    headers: { "Content-Type": "application/json" },
    data: body,
  });
  expect(refused.status()).toBe(401);

  // Signed: the run exists, and the server accepted the payload.
  const accepted = await api.post(`/api/webhook/${trigger.token}`, {
    headers: { "Content-Type": "application/json", "X-Workless-Signature": signature },
    data: body,
  });
  expect(accepted.ok()).toBeTruthy();

  const receipt = await accepted.json();
  expect(receipt.status).toBe("accepted");
  const executionId: number = receipt.execution_id;

  const run = await api.get(`/api/executions/${executionId}`, { headers: auth });
  expect(run.ok()).toBeTruthy();

  const detail = (await run.json()).data;
  expect(detail.triggered_by).toBe("webhook");
  expect(detail.input_data).toMatchObject({ amount: 42, source: "e2e" });

  // The same Idempotency-Key replays the run instead of creating a second one.
  const key = `e2e-${Date.now()}`;
  const first = await api.post(`/api/webhook/${trigger.token}`, {
    headers: { "Content-Type": "application/json", "X-Workless-Signature": signature, "Idempotency-Key": key },
    data: body,
  });
  const again = await api.post(`/api/webhook/${trigger.token}`, {
    headers: { "Content-Type": "application/json", "X-Workless-Signature": signature, "Idempotency-Key": key },
    data: body,
  });

  expect((await first.json()).execution_id).toBe((await again.json()).execution_id);

  await api.dispose();
});
