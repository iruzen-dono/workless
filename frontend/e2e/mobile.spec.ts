import { test, expect, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

const API = "http://127.0.0.1:8001";

/**
 * The shell has been phone-shaped since the Ledger rebuild (the sidebar ends
 * as a scrollable index strip under `md`), but nothing ever loaded the client
 * at a phone width: the suite runs at Playwright's default 1280x720.
 *
 * This spec is the contract that keeps it true — the index scrolls to its last
 * section, and no dashboard page pushes the document wider than the screen.
 * The builder is out of scope: a canvas is a desk screen and stays one.
 */
test.use({ viewport: { width: 390, height: 844 } });

async function signup(): Promise<string> {
  const api = await playwrightRequest.newContext({ baseURL: API });
  const email = `mobile-${Date.now()}@workless.test`;
  const created = await api.post("/api/auth/register", {
    data: {
      name: "Mobile",
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Mobile workspace",
    },
  });
  expect(created.status()).toBe(201);
  const token: string = (await created.json()).data.token;
  await api.dispose();

  return token;
}

async function open(page: Page, token: string, path: string) {
  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value as string);
  }, [token]);
  await page.goto(path);
}

test("the index strip scrolls to its last section on a phone", async ({ page }) => {
  const token = await signup();
  await open(page, token, "/dashboard");

  await expect(page.getByRole("heading", { name: "État du moteur" })).toBeVisible();

  // On a desk the index is a column; on a phone it is a horizontal strip — and
  // a strip nobody can scroll to the end is a menu with items missing.
  const aside = page.locator('aside[aria-label="Index des sections"]');
  await expect(aside).toBeVisible();

  const width = await aside.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(width.scroll, "the ten sections are wider than the phone").toBeGreaterThan(width.client);

  await aside.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });

  const last = aside.getByRole("link", { name: /Analytics/ });
  await expect(last).toBeInViewport();

  await last.click();
  await expect(page).toHaveURL(/\/dashboard\/analytics$/);
});

test("no dashboard page is wider than the phone", async ({ page }) => {
  const token = await signup();

  const pages = [
    "/dashboard",
    "/dashboard/workflows",
    "/dashboard/executions",
    "/dashboard/approvals",
    "/dashboard/schedules",
    "/dashboard/integrations",
    "/dashboard/keys",
    "/dashboard/queue",
    "/dashboard/analytics",
    "/dashboard/assistant",
  ];

  for (const path of pages) {
    await open(page, token, path);
    await page.waitForLoadState("networkidle");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} overflows the 390px viewport`).toBeLessThanOrEqual(0);

    await expect(page.locator("main"), `${path} rendered an empty main`).not.toBeEmpty();
  }
});
