import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ExecutionDetailPage from "./page";
import { executionsApi } from "@/lib/api";

// The page reads the run id from the route and the run itself from the API;
// the test only checks which state is shown when the API answers 404/500.
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "999" }) }));
vi.mock("@/lib/api", () => ({
  executionsApi: {
    get: vi.fn(() => Promise.reject(new Error("API Error: 404"))),
    stream: vi.fn(() => () => {}),
  },
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <ExecutionDetailPage />
    </QueryClientProvider>
  );
}

function finishedRun(pin: { pinned_at: string | null }) {
  return {
    data: {
      id: 999,
      workflow_id: 1,
      workflow_version_id: 1,
      triggered_by: "manual",
      status: "completed",
      started_at: "2026-12-22T10:00:00Z",
      completed_at: "2026-12-22T10:00:02Z",
      duration_ms: 2000,
      error_message: null,
      created_at: "2026-12-22T10:00:00Z",
      step_results: [],
      logs: [],
      ...pin,
    },
  };
}

describe("ExecutionDetailPage", () => {
  it("affiche un message d'erreur et pas « Chargement… » quand l'API échoue", async () => {
    renderPage();

    expect(await screen.findByText("Impossible de charger cette exécution.")).toBeInTheDocument();
    // A purged run used to read "Chargement…" forever (#92).
    expect(screen.queryByText("Chargement…")).not.toBeInTheDocument();
  });

  it("propose d'épingler un run terminé, et de le relâcher quand il l'est déjà", async () => {
    // Retention deletes finished runs on a schedule; the button is the only way a
    // member can stop it, so both states have to be reachable from the page.
    vi.mocked(executionsApi.get).mockResolvedValueOnce(finishedRun({ pinned_at: null }) as never);

    const { unmount } = renderPage();

    expect(await screen.findByText("Épingler")).toBeInTheDocument();
    unmount();

    vi.mocked(executionsApi.get).mockResolvedValueOnce(
      finishedRun({ pinned_at: "2026-12-22T10:05:00Z" }) as never
    );

    renderPage();

    expect(await screen.findByText("Désépingler")).toBeInTheDocument();
  });

  it("suit le flux : un run en pause vit, le snapshot le termine, la page suit sans recharger", async () => {
    // The live view is the one thing a reload cannot prove: the page holds an
    // SSE stream and must render whatever frame arrives. This is the shape the
    // hand-check used to cover.
    const paused = { data: { ...finishedRun({ pinned_at: null }).data, status: "paused", completed_at: null } };
    vi.mocked(executionsApi.get).mockResolvedValueOnce(paused as never);

    let push: ((snapshot: never) => void) | null = null;
    vi.mocked(executionsApi.stream).mockImplementation((_id, onSnapshot) => {
      push = onSnapshot as never;
      return () => {};
    });

    renderPage();

    expect(await screen.findByText("en pause")).toBeInTheDocument();
    expect(executionsApi.stream).toHaveBeenCalledWith(999, expect.any(Function), expect.any(Function));

    // First frame: the stream is alive.
    act(() => push!(paused.data as never));
    expect(await screen.findByText("en direct")).toBeInTheDocument();

    // Last frame: the run is over, the badge goes, the status follows.
    act(() => push!(finishedRun({ pinned_at: null }).data as never));
    expect(await screen.findByText("terminé")).toBeInTheDocument();
    expect(screen.queryByText("en direct")).not.toBeInTheDocument();
  });
});
