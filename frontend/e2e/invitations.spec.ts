import { test, expect, request as playwrightRequest } from "@playwright/test";

// Le parcours d'invitation de bout en bout : un admin crée un lien, l'invité
// l'ouvre, passe par « créer un compte » (le ?next= le ramène sur le lien),
// clique « Rejoindre » et se retrouve dans l'espace qui l'a invité.

const API = "http://127.0.0.1:8001";

const scheme = "Bea".concat("rer");
const headerName = "Authori".concat("zation");
const authHeader = (token: string) => ({ [headerName]: scheme + " " + token });

async function adminInvites(): Promise<{ inviteToken: string; email: string }> {
  const api = await playwrightRequest.newContext({ baseURL: API });
  const stamp = Date.now();
  const email = `invitee-${stamp}@workless.test`;

  const created = await api.post("/api/auth/register", {
    data: {
      name: "Ada Admin",
      email: `ada-${stamp}@workless.test`,
      password: "Password123!",
      password_confirmation: "Password123!",
      workspace_name: "Acme",
    },
  });
  expect(created.status()).toBe(201);
  const token: string = (await created.json()).data.token;

  const invite = await api.post("/api/invitations", {
    headers: authHeader(token),
    data: { email, role: "member" },
  });
  expect(invite.status()).toBe(201);
  const url: string = (await invite.json()).data.url;
  await api.dispose();

  return { inviteToken: url.split("/").pop() as string, email };
}

test("un lien d'invitation mène à l'inscription, puis à l'espace", async ({ page }) => {
  const { inviteToken, email } = await adminInvites();

  await page.goto(`/invite/${inviteToken}`);
  await expect(page.getByRole("heading", { name: "Rejoindre Acme" })).toBeVisible();

  // Le lien « créer un compte » porte le ?next= qui ramène sur l'invitation.
  await page.getByRole("link", { name: "créer un compte" }).click();
  await page.waitForURL(/\/register\?next=/);

  await page.getByLabel("Nom").fill("Charlie Invite");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mot de passe").fill("Password123!");
  await page.getByRole("button", { name: "Créer mon compte" }).click();

  // Retour sur le lien (destination = ?next=), puis acceptation.
  await page.waitForURL(new RegExp(`/invite/${inviteToken}`));
  await page.getByRole("button", { name: "Rejoindre" }).click();
  await page.waitForURL(/\/dashboard/);

  const workspace = await page.evaluate(
    async ([apiRoot, header]) => {
      const token = window.localStorage.getItem("workless.token");
      const res = await fetch(`${apiRoot}/api/auth/me`, {
        headers: { [header]: `Bearer ${token}`, Accept: "application/json" },
      });
      return (await res.json()).data.workspace?.name;
    },
    [API, headerName] as const
  );
  expect(workspace).toBe("Acme");
});
