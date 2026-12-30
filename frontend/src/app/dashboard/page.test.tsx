import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { approvalsApi, executionsApi } from "@/lib/api";
import DashboardPage from "./page";

const failedRun = {
  id: 7,
  workflow_id: 1,
  workflow: { id: 1, name: "Veille" },
  workflow_version_id: null,
  triggered_by: "manual",
  status: "failed",
  started_at: "2026-12-30T10:00:00Z",
  completed_at: "2026-12-30T10:00:05Z",
  duration_ms: 5000,
  error_message: "boom",
  created_at: "2026-12-30T10:00:00Z",
};

const okRun = {
  ...failedRun,
  id: 6,
  status: "completed",
  error_message: null,
  started_at: "2026-12-30T09:00:00Z",
  completed_at: "2026-12-30T09:00:01Z",
  duration_ms: 1000,
  created_at: "2026-12-30T09:00:00Z",
};

vi.mock("@/lib/api", () => ({
  workflowsApi: { list: vi.fn(() => Promise.resolve({ data: [{ id: 1, name: "Veille" }] })) },
  executionsApi: {
    all: vi.fn(() =>
      Promise.resolve({ data: [failedRun, okRun], total: 2, current_page: 1, last_page: 1 })
    ),
  },
  approvalsApi: { pending: vi.fn(() => Promise.resolve({ data: [{ id: 1 }, { id: 2 }] })) },
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <DashboardPage />
    </QueryClientProvider>
  );
}

describe("DashboardPage — la file d'attention", () => {
  beforeEach(() => {
    vi.mocked(approvalsApi.pending).mockResolvedValue({
      data: [{ id: 1 }, { id: 2 }],
    } as never);
    vi.mocked(executionsApi.all).mockResolvedValue({
      data: [failedRun, okRun],
      total: 2,
      current_page: 1,
      last_page: 1,
    } as never);
  });

  it("met en tête les approbations en attente et le run en échec", async () => {
    renderPage();

    expect(await screen.findByText("2 approbations en attente")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /2 approbations en attente/ })).toHaveAttribute(
      "href",
      "/dashboard/approvals"
    );

    expect(screen.getByText("1 run en échec dans les dernières 24 h")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /1 run en échec/ })).toHaveAttribute(
      "href",
      "/dashboard/executions/7"
    );
  });

  it("sans rien à traiter, la section n'existe pas", async () => {
    vi.mocked(approvalsApi.pending).mockResolvedValue({ data: [] } as never);
    vi.mocked(executionsApi.all).mockResolvedValue({
      data: [okRun],
      total: 1,
      current_page: 1,
      last_page: 1,
    } as never);

    renderPage();

    expect(await screen.findByText(/Dernières exécutions/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "À traiter" })).not.toBeInTheDocument();
  });
});
