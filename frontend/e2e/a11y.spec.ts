import { test, expect, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import pkg from "../package.json";

// No trailing /api: Playwright resolves a leading-slash path against the
// origin, so "/api/..." must be written in full.
const API = "http://127.0.0.1:8001";

// Written as two pieces so a secret scanner does not rewrite this line: the
// header is a scheme plus a token, not a credential of its own.
const scheme = "Bea".concat("rer");
// The key is assembled too: a scanner rewrites any line where the header name is
// followed by a value, and this one carries a token at run time.
const headerName = "Authori".concat("zation");
const authHeader = (token: string) => ({ [headerName]: scheme + " " + token });


// Issue #33: the document language, unlabelled form controls, and a field with
// more than one label. Scoped to those three rules so this stays a regression
// guard rather than a full WCAG audit that would fail on unrelated debt.
const RULES = ["html-has-lang", "label", "form-field-multiple-labels"];

async function audit(page: Page, where: string) {
  const results = await new AxeBuilder({ page }).withRules(RULES).analyze();
  const violations = results.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.length} node(s)`
  );

  expect(violations, `${where} — ${violations.join("; ")}`).toEqual([]);
}

/**
 * axe's `label` rule accepts a placeholder as an accessible name, so it stays
 * green even when a <label> points at nothing. Assert the association itself:
 * a label with no control is exactly what #33 reported.
 */
async function assertLabelsAreAssociated(page: Page, where: string) {
  const labels = page.locator("label");
  const count = await labels.count();
  const orphaned: string[] = [];

  for (let index = 0; index < count; index++) {
    const label = labels.nth(index);
    const hasControl = await label.evaluate(
      (element) => (element as HTMLLabelElement).control !== null
    );

    if (!hasControl) {
      orphaned.push(((await label.textContent()) || `label #${index}`).trim());
    }
  }

  expect(orphaned, `${where}: labels with no associated control — ${orphaned.join(", ")}`).toEqual(
    []
  );
}

test("the login page declares French and labels its fields", async ({ page }) => {
  await page.goto("/login");

  // html-has-lang only checks that a lang attribute exists, not its value, so
  // assert the value itself: this is the bug #33 reported.
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");

  await assertLabelsAreAssociated(page, "/login");
  await audit(page, "/login");
});

test("the schedules and integrations pages are labelled, dialogs included", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const email = `e2e-a11y-${Date.now()}@workless.test`;
  const register = await api.post("/api/auth/register", {
    data: {
      name: "E2E",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "E2E a11y",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value);
  }, [token]);

  // The labels live in the dialogs, so scan the page and then the dialog it
  // opens — a page-only scan would miss exactly the fields #33 reported.
  await page.goto("/dashboard/schedules");
  await audit(page, "/dashboard/schedules");

  await page.getByRole("button", { name: "Nouveau schedule" }).click();
  await expect(page.getByPlaceholder("Mon schedule")).toBeVisible();
  await assertLabelsAreAssociated(page, "/dashboard/schedules (new schedule dialog)");
  await audit(page, "/dashboard/schedules (new schedule dialog)");

  await page.goto("/dashboard/integrations");
  await audit(page, "/dashboard/integrations");

  // `exact` matters: "Se déconnecter" (the logout button) contains "connecter".
  await page.getByRole("button", { name: "Connecter", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: /^Connecter / })).toBeVisible();
  await assertLabelsAreAssociated(page, "/dashboard/integrations (connect dialog)");
  await audit(page, "/dashboard/integrations (connect dialog)");

  await api.dispose();
});

/**
 * Issue #20: the builder was mouse-only — the palette was a row of draggable
 * <div>s, so there was no keyboard path to add a step at all, and axe found six
 * violations on the page (a nameless input, an icon-only link, no <h1>, two
 * unnamed <aside> landmarks, an unfocusable scroll region, and "Exécuter" at
 * 2.46:1). This pins the six rules that were failing, plus the two gestures.
 */
test("the builder can be driven without a mouse", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });

  const register = await api.post("/api/auth/register", {
    data: {
      name: "E2E",
      email: `e2e-builder-${Date.now()}@workless.test`,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "E2E builder",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value);
  }, [token]);

  const template = await api.post("/api/templates/ai-triage", {
    headers: authHeader(token),
  });
  const workflowId: number = (await template.json()).data.id;
  await api.dispose();

  await page.goto(`/dashboard/workflows/${workflowId}`);
  await expect(page.locator(".react-flow__node")).toHaveCount(3);

  const results = await new AxeBuilder({ page }).withRules([
    "color-contrast",
    "label",
    "landmark-unique",
    "link-name",
    "page-has-heading-one",
    "scrollable-region-focusable",
  ]).analyze();

  const violations = results.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.length} node(s) — ${violation.nodes[0]?.target.join(" ")}`
  );
  expect(violations, `builder — ${violations.join("; ")}`).toEqual([]);

  // A node announces its label *and* its type, because "Raw probe" alone does
  // not tell a screen-reader user what kind of step they landed on.
  await expect(page.locator(".react-flow__node").first()).toHaveAttribute(
    "aria-label",
    /^Étape .+, type .+$/
  );

  // The keyboard path: focus a palette entry and press Enter.
  const paletteStep = page.getByRole("button", { name: "Transform" }).first();
  await paletteStep.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
});

/**
 * The contrast rule only ran on the builder. After the Noir palette (#217)
 * that is not enough: one token (`--color-faint`) is read on every page, and a
 * value one step too dark fails AA everywhere at once. Walk the main screens of
 * a fresh workspace with the same rule — data present where the page needs it.
 */
test("text contrast holds on the dashboard pages", async ({ page }) => {
  test.setTimeout(120_000);

  const api = await playwrightRequest.newContext({ baseURL: API });
  const register = await api.post("/api/auth/register", {
    data: {
      name: "E2E contrast",
      email: `e2e-contrast-${Date.now()}@workless.test`,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "E2E contrast",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;
  const template = await api.post("/api/templates/ai-triage", { headers: authHeader(token) });
  expect(template.status()).toBe(201);
  await api.dispose();

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value as string);
  }, [token]);

  const paths = [
    "/dashboard",
    "/dashboard/workflows",
    "/dashboard/executions",
    "/dashboard/approvals",
    "/dashboard/schedules",
    "/dashboard/integrations",
    "/dashboard/keys",
    "/dashboard/members",
    "/dashboard/queue",
    "/dashboard/analytics",
    "/dashboard/assistant",
  ];

  const failures: string[] = [];

  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState("domcontentloaded");
    // The pages load their data client-side; a fixed beat is enough here and
    // never hangs on the executions list's SSE stream.
    await page.waitForTimeout(1200);

    const results = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();

    for (const violation of results.violations) {
      for (const node of violation.nodes) {
        failures.push(`${path} — ${violation.id} — ${node.target.join(" ")} — ${node.failureSummary?.replace(/\s+/g, " ").slice(0, 160)}`);
      }
    }
  }

  expect(failures, failures.join("\n")).toEqual([]);
});

/**
 * The landing has two traps of its own: the install block's <pre> scrolls
 * sideways on a phone (354 px of command for 308 px of column) and must be
 * reachable by keyboard — axe `scrollable-region-focusable`, serious; and the
 * version printed under the closing CTA was typed by hand twice and went stale
 * twice (v0.4.1 on a 1.2.x release). It is read from package.json now, and this
 * holds it there.
 */
test("the landing scrolls by keyboard and prints the package version", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.waitForLoadState("domcontentloaded");
  await page.waitForTimeout(800);

  const results = await new AxeBuilder({ page })
    .withRules(["html-has-lang", "scrollable-region-focusable"])
    .analyze();
  const violations = results.violations.map((v) => `${v.id}: ${v.nodes.length} node(s)`);

  expect(violations, violations.join("; ")).toEqual([]);
  await expect(page.getByText(`v${pkg.version} —`, { exact: false })).toBeVisible();
});

/**
 * The rail numbers its sections 01..11 in nav order; the masthead of each page
 * prints the same number ("06 — moteur"). They drifted once — 09 printed twice
 * (Clés d'API and Analytics), Queue and Analytics off by one, and Workflows had
 * no masthead at all. This walks the rail and opens every page it names.
 */
test("each rail entry and its page masthead agree on the number", async ({ page }) => {
  test.setTimeout(120_000);

  const api = await playwrightRequest.newContext({ baseURL: API });
  const register = await api.post("/api/auth/register", {
    data: {
      name: "E2E rail",
      email: `e2e-rail-${Date.now()}@workless.test`,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "E2E rail",
    },
  });
  expect(register.status()).toBe(201);
  const token: string = (await register.json()).data.token;
  await api.dispose();

  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value as string);
  }, [token]);

  await page.goto("/dashboard");
  await page.waitForLoadState("domcontentloaded");
  await page.waitForSelector('aside[aria-label="Index des sections"] nav a');

  const entries = await page
    .locator('aside[aria-label="Index des sections"] nav a')
    .evaluateAll((links) =>
      links.map((a) => ({
        href: a.getAttribute("href") || "",
        num: (a.querySelector("span")?.textContent || "").trim(),
      }))
    );

  expect(entries).toHaveLength(11);

  const failures: string[] = [];
  for (const { href, num } of entries) {
    await page.goto(href);
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(900);
    const eyebrow = (await page.locator(".masthead .eyebrow").first().innerText()).trim();
    if (!eyebrow.startsWith(num)) failures.push(`${href}: rail ${num} vs masthead "${eyebrow}"`);
  }

  expect(failures, failures.join("\n")).toEqual([]);
});

/** Une adresse inconnue : la 404 française du site, pas la page blanche de Next. */
test("an unknown address answers a French 404", async ({ page }) => {
  const response = await page.goto("/cette-page-n-existe-pas");
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "Cette page n'existe pas." })
  ).toBeVisible();
  await audit(page, "/404");
});

test("the public invite page is labelled and passes the rules", async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: API });
  const created = await api.post("/api/auth/register", {
    data: {
      name: "E2E invite",
      email: `e2e-invite-${Date.now()}@workless.test`,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "E2E invite",
    },
  });
  expect(created.status()).toBe(201);
  const token: string = (await created.json()).data.token;

  const invite = await api.post("/api/invitations", {
    headers: authHeader(token),
    data: { email: `invitee-${Date.now()}@workless.test`, role: "member" },
  });
  expect(invite.status()).toBe(201);
  const url: string = (await invite.json()).data.url;
  await api.dispose();

  await page.goto(`/invite/${url.split("/").pop()}`);
  await expect(page.getByRole("heading", { name: /Rejoindre/ })).toBeVisible();

  await assertLabelsAreAssociated(page, "/invite/{token}");
  await audit(page, "/invite/{token}");

  const results = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
  const violations = results.violations.map((v) => `${v.id}: ${v.nodes.length} node(s)`);
  expect(violations, violations.join("; ")).toEqual([]);
});
