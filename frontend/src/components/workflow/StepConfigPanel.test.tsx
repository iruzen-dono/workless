import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { Node } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import StepConfigPanel from "./StepConfigPanel";

// The panel reads the workflow id from the route and the webhook list from the
// API; neither is needed to check which fields it renders for a step type.
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "1" }) }));

function renderPanel(stepType: string) {
  const node = {
    id: "7",
    type: "action",
    position: { x: 0, y: 0 },
    data: { stepType, label: stepType, config: {} },
  } as unknown as Node;

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <StepConfigPanel
        node={node}
        onClose={vi.fn()}
        onDelete={vi.fn()}
        onApply={vi.fn()}
        onLabelChange={vi.fn()}
      />
    </QueryClientProvider>
  );
}

describe("StepConfigPanel", () => {
  it("renders the HTTP fields for an http_request step", () => {
    renderPanel("http_request");

    expect(screen.getByText("URL")).toBeInTheDocument();
    expect(screen.getByText("Headers (JSON)")).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
    expect(screen.getByText("Timeout (seconds)")).toBeInTheDocument();
    expect(screen.queryByText("Delay (seconds)")).not.toBeInTheDocument();
  });

  it("renders the delay field for a delay step and no HTTP field", () => {
    renderPanel("delay");

    expect(screen.getByText("Delay (seconds)")).toBeInTheDocument();
    expect(screen.queryByText("Headers (JSON)")).not.toBeInTheDocument();
    expect(screen.queryByText("URL")).not.toBeInTheDocument();
  });
});
