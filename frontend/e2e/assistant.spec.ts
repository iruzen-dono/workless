import { test, expect, request as playwrightRequest } from "@playwright/test";

const API = "http://127.0.0.1:8001";

/**
 * The Assistant section is a page, not a workflow step: a person asks a question
 * and the agent answers with this workspace in front of it.
 *
 * The agent here is the fixture script (see playwright.config.ts): it echoes the
 * prompt, which is exactly what makes this test useful — if the workspace name
 * comes back in the bubble, the context really travelled from the database to
 * the agent and back to the page.
 */
test("the assistant answers with the workspace context", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `assistant-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "Assistant",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Atelier Jules",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // One workflow with a step, so the context has something to name and the
  // agent has something it can actually start.
  const workflowId: number = (
    await (
      await api.post("/api/workflows", { headers: auth, data: { name: "Rapport de nuit" } })
    ).json()
  ).data.id;
  expect(
    (
      await api.post(`/api/workflows/${workflowId}/steps`, {
        headers: auth,
        data: { label: "Wait", step_type: "delay", config: {} },
      })
    ).status()
  ).toBe(201);

  await page.goto("/login");
  await page.evaluate((value) => {
    window.localStorage.setItem("workless.token", value);
  }, token);

  await page.goto("/dashboard/assistant");

  // The section is in the sidebar, and it loads enabled.
  await expect(page.getByRole("heading", { name: "Assistant" })).toBeVisible();

  // #216: the page said « il ne modifie rien » while the Assistant can run,
  // cancel and re-status. The copy is asserted so it cannot drift back.
  await expect(page.getByText(/il agit quand on le lui demande/)).toBeVisible();
  await expect(page.getByText("il ne modifie rien")).toHaveCount(0);

  await page
    .getByPlaceholder("Écris ta question… (Entrée pour envoyer)")
    .fill("Quels workflows existent ici ?");
  await page.getByRole("button", { name: "Envoyer" }).click();

  // The answer is the prompt echoed by the fixture: workspace name and workflow
  // name prove the context, "ANSWER:" proves it came back through the agent.
  const answer = page.locator("div.whitespace-pre-wrap").last();
  await expect(answer).toContainText("ANSWER:", { timeout: 20_000 });
  await expect(answer).toContainText("Atelier Jules");
  await expect(answer).toContainText("Rapport de nuit");

  // Acting: the agent emits an action block, Workless executes it, and the page
  // shows the real outcome — an execution id, not a promise.
  await page
    .getByPlaceholder("Écris ta question… (Entrée pour envoyer)")
    .fill("Lance le rapport [emit:run]");
  await page.getByRole("button", { name: "Envoyer" }).click();

  await expect(page.getByText(/Exécution #\d+ lancée/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: /Voir l'exécution #\d+/ })).toBeVisible();

  // The block itself never reaches the page as prose.
  await expect(page.getByText("```workless")).toHaveCount(0);

  // The conversation survives a reload: it is stored, not just in memory.
  await page.reload();
  // The question appears twice after reload: its own bubble, and inside the
  // echoed prompt of the answer.
  await expect(page.getByText("Quels workflows existent ici ?").first()).toBeVisible();
});
