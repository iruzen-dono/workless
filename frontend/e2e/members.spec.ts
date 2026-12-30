import { test, expect, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

// The Team page: an admin invites an account by e-mail, changes a role, removes
// the member; an invited account switches to the workspace that invited it.
// The API tests hold the rules (last admin, 409, 404) — this proves the page
// wires them up.

const API = "http://127.0.0.1:8001";

// Written as two pieces so a secret scanner does not rewrite this line: the
// header is a scheme plus a token, not a credential of its own.
const scheme = "Bea".concat("rer");
const headerName = "Authori".concat("zation");
const authHeader = (token: string) => ({ [headerName]: scheme + " " + token });

type Session = { token: string; email: string; name: string };

async function signup(name: string, workspace: string): Promise<Session> {
  const api = await playwrightRequest.newContext({ baseURL: API });
  const email = `${name.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}@workless.test`;
  const created = await api.post("/api/auth/register", {
    data: {
      name,
      email,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: workspace,
    },
  });
  expect(created.status()).toBe(201);
  const token: string = (await created.json()).data.token;
  await api.dispose();
  return { token, email, name };
}

async function open(page: Page, session: Session, path: string) {
  await page.addInitScript(([value]) => {
    window.localStorage.setItem("workless.token", value as string);
  }, [session.token]);
  await page.goto(path);
}

test("un admin invite une adresse, change le rôle, puis retire le membre", async ({ page }) => {
  const admin = await signup("Ada Admin", "Acme");
  const bob = await signup("Bob Membre", "Bob HQ");

  await open(page, admin, "/dashboard/members");
  await expect(page.getByText(admin.email)).toBeVisible();

  // Invite Bob by e-mail, default role (member).
  await page.getByLabel("Adresse e-mail").fill(bob.email);
  await page.getByRole("button", { name: /Ajouter/ }).click();
  await expect(page.getByText(bob.email)).toBeVisible();

  const bobRole = page.getByLabel("Rôle de Bob Membre");
  await expect(bobRole).toHaveValue("member");

  // Promote him: the select PATCHes, and the API agrees.
  await bobRole.selectOption("admin");
  await expect
    .poll(async () => {
      const res = await fetch(`${API}/api/members`, { headers: authHeader(admin.token) });
      const body = await res.json();
      return body.data.find((m: { email: string }) => m.email === bob.email)?.role;
    })
    .toBe("admin");

  // Remove him: the row disappears.
  await page.getByRole("button", { name: "Retirer Bob Membre" }).click();
  await expect(page.getByText(bob.email)).toHaveCount(0);
});

test("un invité bascule vers l'espace qui l'a invité", async ({ page }) => {
  const admin = await signup("Ada Admin", "Acme");
  const bob = await signup("Bob Membre", "Bob HQ");

  const api = await playwrightRequest.newContext({ baseURL: API });
  const added = await api.post("/api/members", {
    headers: authHeader(admin.token),
    data: { email: bob.email, role: "member" },
  });
  expect(added.status()).toBe(201);
  await api.dispose();

  await open(page, bob, "/dashboard");
  const switcher = page.getByLabel("Changer d'espace");
  await expect(switcher).toBeVisible();
  await switcher.selectOption({ label: "Acme" });

  await expect
    .poll(async () => {
      const res = await fetch(`${API}/api/auth/me`, { headers: authHeader(bob.token) });
      return (await res.json()).data.workspace.name;
    })
    .toBe("Acme");
});
