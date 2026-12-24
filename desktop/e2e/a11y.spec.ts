import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { login, seedUser } from "./support";

// The same three rules as the web suite's a11y spec: a regression guard on the
// document language, the form labels and a field with two labels — not a full
// WCAG audit that would fail on unrelated debt.
const RULES = ["html-has-lang", "label", "form-field-multiple-labels"];

async function audit(page: Page, where: string) {
  const results = await new AxeBuilder({ page }).withRules(RULES).analyze();
  const violations = results.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.length} node(s)`
  );

  expect(violations, `${where} — ${violations.join("; ")}`).toEqual([]);
}

test("l'écran de login déclare le français et étiquette ses champs", async ({ page }) => {
  await page.goto("/#/login");

  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await audit(page, "login");

  for (const id of ["server", "email", "password"]) {
    await expect(page.locator(`label[for="${id}"]`)).toHaveCount(1);
  }
});

test("après connexion, Cockpit et Workflows passent les trois règles", async ({ page }) => {
  const email = await seedUser();
  await login(page, email);

  await audit(page, "cockpit");

  await page.getByRole("link", { name: "Workflows", exact: true }).click();
  await expect(page).toHaveURL(/#\/workflows$/);
  await audit(page, "workflows");
});
