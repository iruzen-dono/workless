import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SchedulesPage from "./page";

// The schedules page fetches with `fetch` directly, so the failure is staged at
// that level: a 500 must not read as "Aucun schedule" (#158).
const failingFetch = vi.fn(() =>
  Promise.resolve({
    ok: false,
    status: 500,
    statusText: "Internal Server Error",
    json: () => Promise.resolve({ message: "API Error: 500" }),
  })
);

describe("SchedulesPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("affiche l'erreur de requête, pas « Aucun schedule », quand l'API échoue", async () => {
    vi.stubGlobal("fetch", failingFetch);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <SchedulesPage />
      </QueryClientProvider>
    );

    expect(
      await screen.findByText("Les schedules n'ont pas pu être chargés.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Aucun schedule")).not.toBeInTheDocument();
  });
});
