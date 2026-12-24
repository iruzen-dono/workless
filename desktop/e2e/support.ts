import { expect, request as playwrightRequest, type Page } from "@playwright/test";

// No trailing /api: Playwright resolves a leading-slash path against the
// origin, so "/api/..." must be written in full.
export const API = "http://127.0.0.1:8002";

// A throwaway account, created per test on a database that is rebuilt for the run.
export const PASSWORD = "Password123!";

/** Creates a fresh workspace and its owner through the public register endpoint. */
export async function seedUser(): Promise<string> {
  const email = `desktop-${Date.now()}-${Math.floor(Math.random() * 1e6)}@workless.test`;
  const api = await playwrightRequest.newContext({ baseURL: API });

  const created = await api.post("/api/auth/register", {
    data: {
      name: "Desktop E2E",
      email,
      password: PASSWORD,
      password_confirmation: PASSWORD,
      workspace_name: "Desktop workspace",
    },
  });

  expect(created.status(), await created.text()).toBe(201);
  await api.dispose();

  return email;
}

/**
 * Fills the login form — the server field points at the test backend — and waits
 * for the Cockpit, which is where a successful login lands.
 */
export async function login(page: Page, email: string): Promise<void> {
  await page.goto("/#/login");
  await page.locator("#server").fill(API);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Cockpit" })).toBeVisible();
}
