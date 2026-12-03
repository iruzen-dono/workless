import { test, expect, request as playwrightRequest } from "@playwright/test";

// No trailing /api: Playwright resolves a leading-slash path against the
// origin, so "/api/..." must be written in full.
const API = "http://127.0.0.1:8001";

/**
 * End-to-end smoke: the browser must be able to authenticate, list workflows,
 * render the builder, save it, and keep the graph after a reload. Every one of
 * those steps used to be silently broken by a missing token.
 */
test("a user can log in, open the builder, save and keep the graph", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `e2e-${Date.now()}@workless.test`;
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
  const stepCount = 3;

  // The token is injected exactly where the login form would put it.
  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value);
  }, [token]);

  await page.goto("/dashboard/workflows");
  await expect(page.getByText("Triage IA → Discord").first()).toBeVisible();

  await page.goto(`/dashboard/workflows/${workflowId}`);
  const nodes = page.locator(".react-flow__node");
  await expect(nodes).toHaveCount(stepCount);

  // Drag a step from the palette onto the canvas: that is the flow that used to
  // lose the node (client id sent to /steps/NaN) and it marks the canvas dirty.
  await page
    .locator('aside [draggable="true"]', { hasText: "Transform" })
    .first()
    .dragTo(page.locator(".react-flow__pane"), { targetPosition: { x: 320, y: 380 } });

  await expect(page.locator(".react-flow__node")).toHaveCount(stepCount + 1);

  const save = page.getByRole("button", { name: "Sauvegarder" });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText("Workflow sauvegardé")).toBeVisible();

  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(stepCount + 1);

  // The graph actually persisted: the API agrees on the step count.
  const steps = await api.get(`/api/workflows/${workflowId}/steps`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect((await steps.json()).data).toHaveLength(stepCount + 1);

  await api.dispose();
});

/**
 * The builder accepts keyboard shortcuts now (#13). The one that used to eat
 * characters — Backspace/Delete — is checked first: it must remove the selected
 * node and nothing else, and the undo stack must bring it back.
 */
test("Delete removes the selected node and Ctrl+Z restores it", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `e2e-keys-${Date.now()}@workless.test`;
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

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value);
  }, [token]);

  await page.goto(`/dashboard/workflows/${workflowId}`);
  const nodes = page.locator(".react-flow__node");
  await expect(nodes).toHaveCount(3);

  await nodes.first().click();
  await expect(nodes.first()).toHaveClass(/selected/);

  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(2);

  await page.keyboard.press("Control+z");
  await expect(nodes).toHaveCount(3);

  await api.dispose();
});
