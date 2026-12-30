import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Team from "./Team";
import { invitationsApi } from "../lib/api";

vi.mock("../lib/session", () => ({
  getUser: () => ({ id: 1, role: "admin" }),
}));

vi.mock("../lib/api", () => ({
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
    add: vi.fn(),
    setRole: vi.fn(),
    remove: vi.fn(),
  },
  invitationsApi: {
    list: vi.fn(() => Promise.resolve({ data: [] })),
    create: vi.fn(() =>
      Promise.resolve({
        data: {
          id: 1,
          email: "camille@example.test",
          role: "member",
          expires_at: "2027-01-06T00:00:00Z",
          created_at: null,
          url: "http://localhost:3000/invite/abc",
        },
      })
    ),
    revoke: vi.fn(),
  },
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <Team />
    </QueryClientProvider>
  );
}

describe("Team (desktop)", () => {
  it("liste les membres avec leur rôle", async () => {
    renderPage();

    expect(await screen.findByText("Ada Admin")).toBeInTheDocument();
    expect(screen.getByText("bob@example.test")).toBeInTheDocument();
    expect(screen.getByLabelText("Rôle de Bob")).toHaveValue("member");
  });

  it("un admin crée un lien d'invitation", async () => {
    renderPage();

    await screen.findByText("Ada Admin");
    fireEvent.change(screen.getByLabelText("adresse à inviter"), {
      target: { value: "camille@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Créer le lien/ }));

    await waitFor(() =>
      expect(invitationsApi.create).toHaveBeenCalledWith({
        email: "camille@example.test",
        role: "member",
      })
    );
    expect(await screen.findByText("http://localhost:3000/invite/abc")).toBeInTheDocument();
  });
});
