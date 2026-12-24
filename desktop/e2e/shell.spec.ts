import { expect, test } from "@playwright/test";
import { login, seedUser } from "./support";

// The desktop shell is a React app: login against an instance, then the sidebar
// drives every page through the hash router. These specs walk the one path a
// new user walks — the form, then the Cockpit, then the workflows list.
test("se connecte à une instance et arrive sur le Cockpit", async ({ page }) => {
  const email = await seedUser();

  await login(page, email);
  await expect(page).toHaveURL(/#\/$/);

  // The sidebar drives the shell: the workflows list is one click away.
  // exact: the Cockpit also links "tous les workflows →" to the same route.
  await page.getByRole("link", { name: "Workflows", exact: true }).click();
  await expect(page).toHaveURL(/#\/workflows$/);
  await expect(page.getByRole("heading", { level: 1, name: "Workflows" })).toBeVisible();
});

test("un mauvais mot de passe reste sur le login et dit pourquoi", async ({ page }) => {
  const email = await seedUser();

  await page.goto("/#/login");
  await page.locator("#server").fill("http://127.0.0.1:8002");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("not-the-password");
  await page.getByRole("button", { name: "Se connecter" }).click();

  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/#\/login$/);
  expect(await page.evaluate(() => window.localStorage.getItem("workless.token"))).toBeNull();
});
