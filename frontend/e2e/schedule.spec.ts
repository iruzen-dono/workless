import { test, expect, request as playwrightRequest } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";

const API = "http://127.0.0.1:8001";
const backend = path.resolve(__dirname, "../../backend");

/**
 * A schedule is the only trigger the browser suite never ran end to end. The
 * due check has its PHPUnit tests, but nothing went cron row → due → dispatch
 * → run against the server this suite talks to.
 *
 * The e2e environment has no scheduler ticking — that is why this spec ticks it
 * itself: one `php artisan schedule:check`, in the same SQLite file the
 * Playwright `webServer` uses, with `QUEUE_CONNECTION=sync` so the dispatched
 * job runs inside the tick.
 */
function tick(): string {
  return execFileSync("php", ["artisan", "schedule:check"], {
    cwd: backend,
    encoding: "utf8",
    env: {
      ...process.env,
      APP_KEY: "base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      APP_ENV: "testing",
      APP_DEBUG: "true",
      DB_CONNECTION: "sqlite",
      DB_DATABASE: path.resolve(backend, "database/e2e.sqlite"),
      QUEUE_CONNECTION: "sync",
      CACHE_STORE: "array",
      SESSION_DRIVER: "array",
      WORKLESS_HTTP_ALLOW_PRIVATE: "true",
    },
  });
}

test("a due schedule starts a run, and the schedule says it ran", async () => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `cron-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "Cron",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Cron workspace",
    },
  });
  expect(register.status()).toBe(201);

  const token: string = (await register.json()).data.token;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const workflowId: number = (
    await (await api.post("/api/workflows", { headers: auth, data: { name: "Cron probe" } })).json()
  ).data.id;

  await api.post(`/api/workflows/${workflowId}/steps`, {
    headers: auth,
    data: { label: "Tick", step_type: "delay", config: { seconds: 0 } },
  });

  // Every minute: due whenever the tick lands.
  const created = await api.post("/api/schedules", {
    headers: auth,
    data: {
      name: "Every minute",
      workflow_id: workflowId,
      cron_expression: "* * * * *",
      timezone: "UTC",
      is_active: true,
    },
  });
  expect(created.status()).toBe(201);
  const scheduleId: number = (await created.json()).data.id;

  const runs = async (): Promise<Array<Record<string, unknown>>> => {
    const response = await api.get(`/api/executions?workflow_id=${workflowId}`, { headers: auth });
    expect(response.ok()).toBeTruthy();

    return (await response.json()).data;
  };

  expect((await runs()).length, "nothing fires before a tick").toBe(0);

  const output = tick();
  expect(output, "the tick says what it dispatched").toContain("Dispatched");

  const after = await runs();
  expect(after.length, "the schedule fired exactly one run").toBe(1);
  expect(after[0].triggered_by).toBe("schedule");
  expect(after[0].status, "QUEUE_CONNECTION=sync runs it inside the tick").toBe("completed");

  const schedule = (await (await api.get(`/api/schedules/${scheduleId}`, { headers: auth })).json()).data;
  expect(schedule.last_run_at, "the schedule remembers it ran").toBeTruthy();
});
