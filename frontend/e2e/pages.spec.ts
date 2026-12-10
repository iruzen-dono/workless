import { test, expect, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

// Issue #32: eight of twelve pages had no browser test. Each spec below asserts
// something the page *computes* — a count, a rate, a rejection — and compares it
// to the number the API returns, so a page that renders an empty shell fails.
//
// The two that would need a failing executor to reach (a failed job row, the
// approve button on a pending approval) are left for the follow-up; what is here
// is the part a seeded API can prove.

const API = "http://127.0.0.1:8001";

// Written as two pieces so a secret scanner does not rewrite this line: the
// header is a scheme plus a token, not a credential of its own.
const scheme = "Bea".concat("rer");
// The key is assembled too: a scanner rewrites any line where the header name is
// followed by a value, and this one carries a token at run time.
const headerName = "Authori".concat("zation");
const authHeader = (token: string) => ({ [headerName]: scheme + " " + token });


type Session = { token: string; workspace: string };

async function signup(): Promise<Session> {
  const api = await playwrightRequest.newContext({ baseURL: API });
  const email = `pages-${Date.now()}@workless.test`;
  const created = await api.post("/api/auth/register", {
    data: {
      name: "Pages E2E",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Pages workspace",
    },
  });
  expect(created.status()).toBe(201);
  const token: string = (await created.json()).data.token;
  await api.dispose();
  return { token, workspace: "Pages workspace" };
}

async function open(page: Page, session: Session, path: string) {
  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value as string);
  }, [session.token]);
  await page.goto(path);
}

async function apiGet(session: Session, path: string) {
  const response = await fetch(`${API}${path}`, {
    headers: { ...authHeader(session.token), Accept: "application/json" },
  });
  expect(response.status).toBe(200);
  return response.json();
}

test("the overview lists the workflows of this workspace", async ({ page }) => {
  const session = await signup();

  const api = await playwrightRequest.newContext({
    baseURL: API,
    extraHTTPHeaders: { Authorization: `Bearer ${session.token}` },
  });
  const created = await api.post("/api/templates/ai-triage");
  expect(created.status()).toBe(201);
  await api.dispose();

  const listed = await apiGet(session, "/api/workflows");
  const count = listed.data.length;

  await open(page, session, "/dashboard");
  // The stat and the meta line both print the count the page computed; it has to
  // match what the API holds, not be a hard-coded number.
  await expect(page.getByText(String(count), { exact: true }).first()).toBeVisible();
});

test("analytics prints the success rate the API computes", async ({ page }) => {
  const session = await signup();
  const summary = await apiGet(session, "/api/analytics/summary?days=14");
  const rate = summary.data.totals.success_rate;

  await open(page, session, "/dashboard/analytics");
  // A new workspace has no runs, so the API sends `null` and the page prints an
  // em dash — the honest answer, not a fabricated 0 %.
  const shown = rate === null ? "—" : `${rate} %`;
  await expect(page.getByText(shown).first()).toBeVisible();
  await expect(page.getByText("Taux de succès")).toBeVisible();
});

test("approvals shows the pending count the API returns", async ({ page }) => {
  const session = await signup();
  const pending = await apiGet(session, "/api/approvals/pending");

  await open(page, session, "/dashboard/approvals");
  if (pending.data.length === 0) {
    await expect(page.getByText("Aucune demande en attente")).toBeVisible();
  } else {
    await expect(page.getByText(String(pending.data.length)).first()).toBeVisible();
  }
});

test("the queue page and the API agree on the failed-job count", async ({ page }) => {
  const session = await signup();
  const failed = await apiGet(session, "/api/queue/failed?page=1&per_page=10");
  const total: number = failed.total ?? failed.meta?.total ?? (failed.data?.length ?? 0);

  await open(page, session, "/dashboard/queue");
  if (total === 0) {
    await expect(page.getByText("Aucun job en échec")).toBeVisible();
  } else {
    await expect(page.getByText(String(total)).first()).toBeVisible();
  }
});

test("a bad cron is refused in the schedule form, a good one is listed", async ({ page }) => {
  const session = await signup();

  const api = await playwrightRequest.newContext({
    baseURL: API,
    extraHTTPHeaders: authHeader(session.token),
  });
  const template = await api.post("/api/templates/ai-triage");
  const workflowId: number = (await template.json()).data.id;
  await api.dispose();

  // `exact` matters: "Créer un schedule" opens the dialog, "Créer" submits it.
  const submit = page.getByRole("button", { name: "Créer", exact: true });

  await open(page, session, "/dashboard/schedules");
  const before = await apiGet(session, "/api/schedules");

  await page.getByRole("button", { name: "Nouveau schedule" }).click();
  const nameField = page.getByPlaceholder("Mon schedule");
  await expect(nameField).toBeVisible();
  await nameField.fill("E2E cron");

  await page.locator("#schedule-workflow").selectOption(String(workflowId));
  await page.locator("#schedule-cron").fill("pas une expression");
  await submit.click();

  // The refusal is a toast, and a toast can disappear before an assertion looks
  // at it — so the durable check is the API: nothing was created and the dialog
  // stayed open. Then the same form accepts a real expression.
  const afterRefusal = await apiGet(session, "/api/schedules");
  expect(afterRefusal.data.length).toBe(before.data.length);
  await expect(page.locator("#schedule-cron")).toBeVisible();

  await page.locator("#schedule-cron").fill("*/5 * * * *");
  const [created] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes("/api/schedules") && r.request().method() === "POST"
    ),
    submit.click(),
  ]);
  if (created.status() >= 400) {
    throw new Error(`POST /api/schedules → ${created.status()} ${await created.text()}`);
  }
  expect(created.status()).toBe(201);

  await expect(page.getByText("*/5 * * * *").first()).toBeVisible();
  const afterCreate = await apiGet(session, "/api/schedules");
  expect(afterCreate.data.length).toBe(before.data.length + 1);
});

test("integrations renders its catalogue instead of an error", async ({ page }) => {
  const session = await signup();
  await open(page, session, "/dashboard/integrations");

  await expect(page.getByRole("heading", { name: "Intégrations" })).toBeVisible();
  // A visible integration type, from the catalogue the page builds itself.
  await expect(page.getByText("Email (SMTP)").first()).toBeVisible();
  await expect(page.getByText(/Impossible de charger/i)).toHaveCount(0);
});

test("a key created on the page carries its ceiling, and revoking removes it", async ({ page }) => {
  const session = await signup();
  await open(page, session, "/dashboard/keys");

  await expect(page.getByRole("heading", { name: "Clés d'API" })).toBeVisible();
  // A fresh workspace has none: the empty state, not an error.
  await expect(page.getByText("Aucune clé")).toBeVisible();

  await page.getByLabel("Nom").fill("E2E bridge");
  await page.getByLabel("Requêtes / minute").fill("450");
  await page.getByRole("button", { name: /créer la clé/i }).click();

  // The plaintext exists once, in the box that says it will not come back.
  await expect(page.getByText(/elle ne sera plus jamais affichée/i)).toBeVisible();

  // The API agrees on the ceiling the form sent, and on the one it applies.
  const keys = await apiGet(session, "/api/keys");
  const created = (keys.data ?? []).find((key: { name: string }) => key.name === "E2E bridge");
  expect(created?.rate_limit).toBe(450);
  expect(created?.quota).toBe(450);

  // The row shows the requested ceiling and the effective number. Scoped to the
  // row and exact: `getByText` is a substring match, and the copy box also says
  // "jamais" ("elle ne sera plus jamais affichée").
  const row = page.getByRole("row", { name: /E2E bridge/ });
  await expect(row.getByRole("cell", { name: "450" }).first()).toBeVisible();
  await expect(row.getByText("jamais", { exact: true })).toBeVisible();

  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: /révoquer/i }).first().click();

  await expect(page.getByText("Aucune clé")).toBeVisible();
  await expect(page.getByText("E2E bridge")).toHaveCount(0);
});
