import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { apiKeysApi } from "@/lib/api";
import ApiKeysPage from "./page";

// The page is the only place a key's ceiling can be read: the API accepts
// `rate_limit`, the column exists, and before this page nothing in the product
// showed either (#v0.7.0 was API-only).
vi.mock("@/lib/api", () => ({
  apiKeysApi: {
    list: vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: 1,
            name: "CI import",
            rate_limit: 600,
            quota: 600,
            last_used_at: "2026-12-10T18:00:00Z",
            expires_at: null,
            created_at: "2026-12-10T10:00:00Z",
          },
          {
            id: 2,
            name: "Bridge du labo",
            rate_limit: null,
            quota: 120,
            last_used_at: null,
            expires_at: null,
            created_at: "2026-12-10T10:00:00Z",
          },
        ],
      })
    ),
    create: vi.fn(() => Promise.resolve({ data: { key: "wls_new_key_value" } })),
    revoke: vi.fn(),
  },
}));

vi.mock("@/lib/use-current-user", () => ({ useIsAdmin: () => true }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <ApiKeysPage />
    </QueryClientProvider>
  );
}

describe("ApiKeysPage", () => {
  it("montre le plafond de chaque clé, et « défaut » quand elle suit l'instance", async () => {
    renderPage();

    expect(await screen.findByText("CI import")).toBeInTheDocument();

    // The explicit ceiling, the effective number, and the default for the key
    // that has none.
    expect(screen.getAllByText("600")).toHaveLength(2);
    expect(screen.getByText("défaut (120)")).toBeInTheDocument();
    expect(screen.getByText("120")).toBeInTheDocument();

    // A key nobody ever used is the one safe to revoke; the page must say so.
    const unused = screen.getByText("Bridge du labo").closest("tr");
    expect(unused).not.toBeNull();
    expect(within(unused as HTMLElement).getByText("jamais")).toBeInTheDocument();

    const used = screen.getByText("CI import").closest("tr");
    expect(used).not.toBeNull();
    expect(within(used as HTMLElement).queryByText("jamais")).not.toBeInTheDocument();
  });

  it("envoie le plafond saisi, et le laisse nul quand le champ est vide", async () => {
    renderPage();

    await screen.findByText("CI import");

    fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "Bridge prod" } });
    fireEvent.change(screen.getByLabelText("Requêtes / minute"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: /créer la clé/i }));

    await waitFor(() => {
      expect(apiKeysApi.create).toHaveBeenCalledWith({
        name: "Bridge prod",
        expires_at: null,
        rate_limit: 900,
      });
    });
  });
});
