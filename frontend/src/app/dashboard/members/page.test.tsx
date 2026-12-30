import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { membersApi, workspacesApi } from "@/lib/api";
import MembersPage from "./page";

const admin = { value: true };

vi.mock("@/lib/api", () => ({
  membersApi: {
    list: vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: 1,
            user_id: 1,
            name: "Ada Admin",
            email: "ada@example.test",
            role: "admin",
            joined_at: "2026-12-01T10:00:00Z",
          },
          {
            id: 2,
            user_id: 2,
            name: "Bob",
            email: "bob@example.test",
            role: "member",
            joined_at: "2026-12-10T10:00:00Z",
          },
        ],
      })
    ),
    add: vi.fn(() => Promise.resolve({ data: { id: 3, name: "Camille", email: "camille@example.test", role: "member" } })),
    setRole: vi.fn(),
    remove: vi.fn(),
  },
  workspacesApi: {
    rename: vi.fn(() =>
      Promise.resolve({ data: { id: 1, name: "Acme Labs", slug: "acme" } })
    ),
  },
}));

vi.mock("@/lib/use-current-user", () => ({
  useIsAdmin: () => admin.value,
  useCurrentUser: () => ({ data: { data: { id: 1, workspace: { id: 1, name: "Acme", slug: "acme" } } } }),
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <MembersPage />
    </QueryClientProvider>
  );
}

describe("MembersPage", () => {
  beforeEach(() => {
    admin.value = true;
    vi.mocked(membersApi.add).mockClear();
    vi.mocked(workspacesApi.rename).mockClear();
  });

  it("liste les membres avec leur rôle", async () => {
    renderPage();

    expect(await screen.findByText("Ada Admin")).toBeInTheDocument();
    expect(screen.getByText("bob@example.test")).toBeInTheDocument();
    expect(screen.getByText("vous")).toBeInTheDocument();
  });

  it("un admin invite une adresse existante avec le rôle choisi", async () => {
    renderPage();

    await screen.findByText("Ada Admin");
    fireEvent.change(screen.getByLabelText("Adresse e-mail"), {
      target: { value: "camille@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Rôle"), { target: { value: "admin" } });
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }));

    await waitFor(() =>
      expect(membersApi.add).toHaveBeenCalledWith({ email: "camille@example.test", role: "admin" })
    );
  });

  it("un admin renomme l'espace depuis la page", async () => {
    renderPage();

    await screen.findByText("Ada Admin");
    const field = screen.getByLabelText("Nom de l'espace");
    expect(field).toHaveValue("Acme");
    fireEvent.change(field, { target: { value: "Acme Labs" } });
    fireEvent.click(screen.getByRole("button", { name: "Renommer" }));

    await waitFor(() => expect(workspacesApi.rename).toHaveBeenCalledWith(1, "Acme Labs"));
  });

  it("un membre simple ne voit pas le formulaire d'invitation", async () => {
    admin.value = false;
    renderPage();

    await screen.findByText("Ada Admin");
    expect(screen.queryByLabelText("Adresse e-mail")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ajouter/ })).not.toBeInTheDocument();
  });
});
