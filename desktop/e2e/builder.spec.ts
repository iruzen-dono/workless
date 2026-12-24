import { expect, test } from "@playwright/test";
import { API, login, seedUser } from "./support";

// Le panneau d'étape du Builder desktop : un formulaire par type (les `fields`
// que le runner décrit sur GET /api/steps/types), pas un bloc JSON à écrire.
test("le panneau d'étape rend un formulaire par type, et la config survit au save", async ({
  page,
}) => {
  const email = await seedUser();
  await login(page, email);

  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  expect(token).toBeTruthy();

  const created = await page.request.post(`${API}/api/workflows`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: "E2E builder form" },
  });
  expect(created.status(), await created.text()).toBe(201);
  const wfId = (await created.json()).data.id;

  await page.goto(`/#/workflows/${wfId}/build`);

  // La palette « Ajouter une étape » liste les types du serveur.
  await page.locator('[title="Ajouter une étape delay"]').click();

  // Le panneau montre le champ décrit par le runner, pas le textarea « Config (JSON) ».
  const delayField = page.locator("#b-field-delay_seconds");
  await expect(delayField).toBeVisible();
  await expect(page.locator("#b-config")).toHaveCount(0);

  await delayField.fill("45");

  // La bascule vers la config brute existe et porte la valeur tapée.
  await page.getByRole("button", { name: "Éditer la config brute (JSON)" }).click();
  await expect(page.locator("#b-config")).toHaveValue(/"delay_seconds": "45"/);

  await page.getByRole("button", { name: "Revenir au formulaire" }).click();
  await expect(delayField).toHaveValue("45");

  // Enregistrer (attendre le POST : le bouton dit « Enregistrement… » pendant ce temps,
  // et le pill « non enregistré » disparaît quand le save est fini), recharger, rouvrir.
  const saving = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith(`/api/workflows/${wfId}/steps`),
  );
  await page.getByRole("button", { name: "Enregistrer" }).click();
  expect((await saving).status()).toBe(201);
  await expect(page.getByText("non enregistré")).toHaveCount(0);

  const steps = await page.request.get(`${API}/api/workflows/${wfId}/steps`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const rows = (await steps.json()).data;
  expect(rows).toHaveLength(1);
  expect(rows[0].step_type).toBe("delay");
  expect(rows[0].config.delay_seconds).toBe("45");

  await page.reload();
  await page.locator(".react-flow__node").first().click();
  await expect(page.locator("#b-field-delay_seconds")).toHaveValue("45");
});

// Un type sans champs décrits (error_handler) reste en JSON, mais le dit.
test("un type sans fields reste en JSON avec un mot d'explication", async ({ page }) => {
  const email = await seedUser();
  await login(page, email);

  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  const created = await page.request.post(`${API}/api/workflows`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: "E2E raw json step" },
  });
  const wfId = (await created.json()).data.id;

  await page.goto(`/#/workflows/${wfId}/build`);
  await page.locator('[title="Ajouter une étape error_handler"]').click();

  await expect(page.locator("#b-config")).toBeVisible();
  await expect(page.getByText("Ce type ne décrit pas ses champs")).toBeVisible();
});

// Les déclencheurs : schedule a un champ cron, trigger/webhook n'ont rien à
// configurer (le moteur génère l'URL) — et ils sont dans la palette.
test("schedule → champ cron ; trigger → pas de JSON du tout", async ({ page }) => {
  const email = await seedUser();
  await login(page, email);

  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  const created = await page.request.post(`${API}/api/workflows`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: "E2E schedule + trigger" },
  });
  const wfId = (await created.json()).data.id;

  await page.goto(`/#/workflows/${wfId}/build`);

  await page.locator('[title="Ajouter une étape schedule"]').click();
  const cron = page.locator("#b-field-cron");
  await expect(cron).toBeVisible();
  await expect(page.locator("#b-config")).toHaveCount(0);
  await cron.fill("0 9 * * 1-5");

  // Le panneau d'étape remplace la palette : le bouton « Étape » la ramène.
  await page.locator('[title="Revenir à la palette pour ajouter une étape"]').click();
  await page.locator('[title="Ajouter une étape webhook"]').click();
  await expect(page.getByText("Rien à configurer")).toBeVisible();
  await expect(page.locator("#b-config")).toHaveCount(0);

  const saving = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith(`/api/workflows/${wfId}/steps`),
  );
  await page.getByRole("button", { name: "Enregistrer" }).click();
  expect((await saving).status()).toBe(201);
  await expect(page.getByText("non enregistré")).toHaveCount(0);

  const steps = await page.request.get(`${API}/api/workflows/${wfId}/steps`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const rows = (await steps.json()).data as { step_type: string; config: Record<string, unknown> }[];
  expect(rows.map((r) => r.step_type)).toEqual(["schedule", "webhook"]);
  expect(rows[0].config.cron).toBe("0 9 * * 1-5");
});

// Le parcours « humain » complet : une étape, Enregistrer, Déployer, Exécuter.
test("un workflow webhook s'enregistre, se déploie et s'exécute depuis le Builder", async ({
  page,
}) => {
  const email = await seedUser();
  await login(page, email);

  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  const created = await page.request.post(`${API}/api/workflows`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: "E2E flow" },
  });
  const wfId = (await created.json()).data.id;

  await page.goto(`/#/workflows/${wfId}/build`);
  await page.locator('[title="Ajouter une étape webhook"]').click();

  const saving = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith(`/api/workflows/${wfId}/steps`),
  );
  await page.getByRole("button", { name: "Enregistrer" }).click();
  expect((await saving).status()).toBe(201);

  await page.getByRole("button", { name: "Déployer" }).click();
  await expect
    .poll(
      async () => {
        const r = await page.request.get(`${API}/api/workflows/${wfId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return (await r.json()).data.status as string;
      },
      { timeout: 10_000 },
    )
    .toBe("active");

  await page.getByRole("button", { name: "Exécuter" }).click();
  await expect(page).toHaveURL(/#\/runs\/\d+/);
  await expect(page.getByText("completed")).toBeVisible({ timeout: 30_000 });
});
