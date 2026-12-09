import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import IntegrationsPage from "./page";

// The page's job when the list call dies: say so, instead of drawing every
// integration as "not connected" with a 0 / 0 counter (#158).
vi.mock("@/lib/api", () => ({
  integrationsApi: {
    list: vi.fn(() => Promise.reject(new Error("API Error: 500"))),
    connect: vi.fn(),
    disconnect: vi.fn(),
  },
}));

vi.mock("@/lib/use-current-user", () => ({ useIsAdmin: () => true }));

describe("IntegrationsPage", () => {
  it("affiche l'erreur de requête, pas « 0 / 0 » ni des intégrations déconnectées", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <IntegrationsPage />
      </QueryClientProvider>
    );

    expect(
      await screen.findByText("Les intégrations n'ont pas pu être chargés.")
    ).toBeInTheDocument();

    // The counter would claim zero connections, and the grid would mark every
    // existing integration as absent.
    expect(screen.queryByText("0 / 0")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Connecter" })).not.toBeInTheDocument();
  });
});
