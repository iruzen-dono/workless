import { test, expect, request as playwrightRequest } from "@playwright/test";

const API = "http://127.0.0.1:8001";

/**
 * The comparison is the product's answer to "why did this run fail where the
 * previous one passed", so it has to work on two real executions, not on two
 * rows inserted by a fixture.
 *
 * The trick: the same workflow, same step id, but the step config changes
 * between the two runs (a closed port, then a reachable one). Same graph shape,
 * different outcome — exactly the case someone debugs.
 */
test("comparing two runs names the step that diverged", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `compare-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "Compare",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Compare workspace",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const workflowId: number = (
    await (await api.post("/api/workflows", { headers: auth, data: { name: "Compare probe" } })).json()
  ).data.id;

  const stepId: number = (
    await (
      await api.post(`/api/workflows/${workflowId}/steps`, {
        headers: auth,
        data: {
          label: "Probe",
          step_type: "http_request",
          config: { method: "GET", url: "http://127.0.0.1:8123/closed" },
        },
      })
    ).json()
  ).data.id;

  // Run 1: the port is closed, the step fails.
  const broken: number = (
    await (await api.post(`/api/workflows/${workflowId}/execute`, { headers: auth })).json()
  ).data.id;

  // Make the same step reachable, keeping its id, then run again. The target is
  // the Next server on 3100, not the API itself: `php artisan serve` is
  // single-threaded, so a step calling back into it deadlocks the run.
  await api.put(`/api/workflows/${workflowId}/steps/${stepId}`, {
    headers: auth,
    data: { config: { method: "GET", url: "http://localhost:3100/login" } },
  });

  const good: number = (
    await (await api.post(`/api/workflows/${workflowId}/execute`, { headers: auth })).json()
  ).data.id;

  const settled = async (id: number) => {
    for (let i = 0; i < 20; i++) {
      const status = (await (await api.get(`/api/executions/${id}`, { headers: auth })).json()).data.status;
      if (status === "completed" || status === "failed") return status;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return "timeout";
  };

  expect(await settled(broken)).toBe("failed");
  expect(await settled(good)).toBe("completed");

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value);
  }, [token]);

  await page.goto(`/dashboard/executions/${broken}/compare?with=${good}`);

  // The banner names the step and both outcomes.
  const banner = page.getByText(/Première divergence/);
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Probe");
  await expect(banner).toContainText("failed");
  await expect(banner).toContainText("completed");

  // The table shows both runs for that step. Scope to the row: "failed" also
  // appears in the summary card, so an unscoped text match is ambiguous.
  const row = page.locator("tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row.first()).toContainText("failed");
  await expect(row.first()).toContainText("completed");
  // The step's output payloads differ; the Données column names which side moved.
  await expect(row.first()).toContainText("sortie ≠");

  // And the default target (no ?with=) resolves to the successful run.
  await page.goto(`/dashboard/executions/${broken}/compare`);
  await expect(page.getByText(/Première divergence/)).toBeVisible();

  await api.dispose();
});
