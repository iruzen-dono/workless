import { test, expect, request as playwrightRequest } from "@playwright/test";

// No trailing /api: Playwright resolves a leading-slash path against the
// origin, so "/api/..." must be written in full.
const API = "http://127.0.0.1:8001";

/**
 * The executions list used to render only the first page: the header showed
 * the real total ("21 exécution(s)") but there was no way to reach runs past
 * the first 20. This drives the prev/next controls and checks the edges.
 */
test("the executions list paginates and the filter resets the page", async ({ page }) => {
  // This one creates 21 runs through a `QUEUE_CONNECTION=sync` backend, so each
  // POST also executes the workflow. Measured at ~40 s alone — close enough to
  // the 60 s default that a loaded machine tipped it over once in two full-suite
  // runs. The subject is pagination, not speed.
  test.setTimeout(120_000);

  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `e2e-exec-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "E2E",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "E2E workspace",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;

  const created = await api.post("/api/templates/ai-triage", {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(created.status()).toBe(201);
  const workflowId: number = (await created.json()).data.id;

  // Seed 21 runs (per_page defaults to 20, so page 2 holds exactly one). Each
  // run fails fast at the AI step (no OPENAI_API_KEY) but the row is kept.
  for (let i = 0; i < 21; i++) {
    const run = await api.post(`/api/workflows/${workflowId}/execute`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(run.status()).toBe(201);
  }

  const listing = await api.get("/api/executions", {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect((await listing.json()).total).toBe(21);

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value);
  }, [token]);

  await page.goto("/dashboard/executions");

  // Page 1: 20 rows, "Précédent" disabled at the first edge.
  await expect(page.getByText("page 1 / 2")).toBeVisible();
  await expect(page.getByText("21 exécution(s)")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await expect(page.getByRole("button", { name: "Précédent" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Suivant" })).toBeEnabled();

  // Page 2 (the last page): one row, "Suivant" disabled at the last edge.
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.getByText("page 2 / 2")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Précédent" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Suivant" })).toBeDisabled();

  // A filter with no rows shows no pager at all: two dead buttons above an
  // empty table is noise, and issue #11 asked for exactly that.
  await page.getByRole("button", { name: "en pause" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Précédent" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Suivant" })).toHaveCount(0);

  // Back to "Toutes": the filter reset the page to 1 (20 rows, not page 2).
  await page.getByRole("button", { name: "Toutes" }).click();
  await expect(page.getByText("page 1 / 2")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(20);

  await api.dispose();
});
