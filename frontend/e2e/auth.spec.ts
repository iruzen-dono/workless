import { test, expect, request as playwrightRequest } from "@playwright/test";

// Issue #32: every other spec minted a token behind the scenes, so the one form
// a new user actually meets — the login form — was never submitted in a browser.
// These two specs drive it for real, plus the register form beside it.

const API = "http://127.0.0.1:8001";

async function seedUser(email: string, password: string) {
  const api = await playwrightRequest.newContext({ baseURL: API });
  const created = await api.post("/api/auth/register", {
    data: {
      name: "Form E2E",
      email,
      password,
      password_confirmation: password,
      workspace_name: "Form workspace",
    },
  });
  expect(created.status()).toBe(201);
  await api.dispose();
}

test("a wrong password keeps the user on /login and says why", async ({ page }) => {
  const email = `wrong-${Date.now()}@workless.test`;
  await seedUser(email, "Password123!");

  await page.goto("/login");
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/mot de passe|password/i).fill("not-the-password");
  await page.getByRole("button", { name: /connexion|connecter|sign in/i }).click();

  // The page must not pretend to log in: same URL, an alert, no token.
  // `.first()`: Next renders its own route announcer with role="alert".
  await expect(page.getByRole("alert").first()).toContainText("Email ou mot de passe incorrect");
  await expect(page).toHaveURL(/\/login$/);
  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  expect(token).toBeNull();
});

test("the right password lands on the dashboard with a token", async ({ page }) => {
  const email = `right-${Date.now()}@workless.test`;
  const password = "Password123!";
  await seedUser(email, password);

  await page.goto("/login");
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/mot de passe|password/i).fill(password);
  await page.getByRole("button", { name: /connexion|connecter|sign in/i }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  expect(token).toBeTruthy();

  // And the token is not a string the app merely stores: the dashboard loads
  // with it, which is the part a stored-but-invalid token would break.
  await expect(page.getByText(/workflows/i).first()).toBeVisible();
});

test("the register form refuses a password the API rejects", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(/nom|name/i).first().fill("Form E2E");
  await page.getByLabel(/email/i).fill(`short-${Date.now()}@workless.test`);
  await page.getByLabel(/mot de passe|password/i).first().fill("court");
  // The confirmation field, when the form has one, must match.
  const confirmation = page.getByLabel(/confirmation|confirmer/i);
  if (await confirmation.count()) {
    await confirmation.fill("court");
  }
  await page.getByLabel(/espace|workspace/i).fill("Form workspace");
  await page.getByRole("button", { name: /inscri|créer|register|sign up/i }).click();

  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/register$/);
});

test("the register form signs a new workspace in", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(/nom|name/i).first().fill("Form E2E");
  await page.getByLabel(/email/i).fill(`new-${Date.now()}@workless.test`);
  await page.getByLabel(/mot de passe|password/i).first().fill("Password123!");
  const confirmation = page.getByLabel(/confirmation|confirmer/i);
  if (await confirmation.count()) {
    await confirmation.fill("Password123!");
  }
  await page.getByLabel(/espace|workspace/i).fill("Form workspace");
  await page.getByRole("button", { name: /inscri|créer|register|sign up/i }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  const token = await page.evaluate(() => window.localStorage.getItem("workless.token"));
  expect(token).toBeTruthy();
});

test("logging out clears the token and the dashboard is closed again", async ({ page }) => {
  const email = `logout-${Date.now()}@workless.test`;
  const password = "Password123!";
  await seedUser(email, password);

  await page.goto("/login");
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/mot de passe|password/i).fill(password);
  await page.getByRole("button", { name: /connexion|connecter|sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.getByRole("button", { name: "Se déconnecter" }).click();

  // The login form is back and the token is gone.
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => window.localStorage.getItem("workless.token"))).toBeNull();

  // And the browser cannot walk back in with a dead session.
  await page.goto("/dashboard/workflows");
  await expect(page).toHaveURL(/\/login$/);
});

test("a token the API refuses sends the browser back to the login page", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => window.localStorage.setItem("workless.token", "not-a-real-token"));

  await page.goto("/dashboard/workflows");

  // A revoked or expired token must not leave the user staring at an empty
  // page: the 401 clears it and returns to the form — a client-side redirect
  // would keep React Query and the canvas store alive under a dead session.
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => window.localStorage.getItem("workless.token"))).toBeNull();
});
