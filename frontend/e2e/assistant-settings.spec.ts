import { test, expect, request as playwrightRequest } from "@playwright/test";

const API = "http://127.0.0.1:8001";

/**
 * The Assistant's engine is a workspace's choice, not the image's.
 *
 * The "Moteur" panel writes it, the API keeps it (and never gives the key
 * back), and a reload reads the saved answer: the key's placeholder is the
 * only proof the field ever held something.
 */
test("a workspace saves its assistant engine from the Moteur panel", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `assistant-engine-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "Moteur",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Atelier Moteur",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  await page.goto("/login");
  await page.evaluate((value) => {
    window.localStorage.setItem("workless.token", value);
  }, token);
  await page.goto("/dashboard/assistant");

  // The panel starts on the instance's configuration.
  await page.getByRole("button", { name: "Moteur" }).click();
  await expect(page.getByText("Moteur de l'assistant")).toBeVisible();

  // Pick the provider-key engine: Claude, with a key and a model.
  await page.getByRole("button", { name: "Clé API" }).click();
  await page.getByLabel("Fournisseur").selectOption("anthropic");
  await page.getByLabel("Clé API").fill("sk-ant-e2e-secret");
  await page.getByLabel("Modèle").fill("claude-sonnet-4-5");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Réglage enregistré.")).toBeVisible();

  // Server side: backend api, key stored (has_api_key) and never echoed.
  const saved = await api.get("/api/assistant/settings", { headers: auth });
  expect(saved.status()).toBe(200);
  const data = (await saved.json()).data;
  expect(data.backend).toBe("api");
  expect(data.api).toMatchObject({ provider: "anthropic", model: "claude-sonnet-4-5", has_api_key: true });
  expect(JSON.stringify(data)).not.toContain("sk-ant-e2e-secret");

  // Reload: the panel reads the answer back; the key is masked, not shown.
  await page.reload();
  await page.getByRole("button", { name: "Moteur" }).click();
  await expect(page.getByRole("button", { name: "Revenir à l'instance" })).toBeVisible();
  await expect(page.getByLabel("Modèle")).toHaveValue("claude-sonnet-4-5");
  await expect(page.getByLabel("Clé API")).toHaveAttribute("placeholder", /enregistrée/);

  // An empty key field keeps the stored one when saving again.
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Réglage enregistré.")).toBeVisible();
  const again = await api.get("/api/assistant/settings", { headers: auth });
  expect((await again.json()).data.api.has_api_key).toBe(true);

  // And "Revenir à l'instance" deletes the row.
  await page.getByRole("button", { name: "Revenir à l'instance" }).click();
  await expect(page.getByText("Retour à la configuration de l'instance.")).toBeVisible();
  const back = await api.get("/api/assistant/settings", { headers: auth });
  expect((await back.json()).data.backend).toBe("env");
});
