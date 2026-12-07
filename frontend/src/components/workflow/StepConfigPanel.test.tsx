import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Node } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import { stepTypesApi } from "@/lib/api";
import StepConfigPanel from "./StepConfigPanel";

// The panel reads the workflow id from the route and the webhook list from the
// API; neither is needed to check which fields it renders for a step type.
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "1" }) }));

/**
 * Since #135 the panel no longer keeps its own copy of the fields: for every
 * type that is not a trigger or a dataset picker it renders what the runner
 * declares through `GET /api/steps/types`. The labels below are the ones the
 * runners ship (French, with the unit in the label) — the panel draws them, so
 * the test feeds the same shape the endpoint returns.
 */
const SCHEMAS = {
  http_request: [
    { key: "method", label: "Method", type: "select", options: [] },
    { key: "url", label: "URL", type: "text", placeholder: "https://api.example.com/endpoint" },
    {
      key: "headers",
      label: "Headers (JSON)",
      type: "textarea",
      placeholder: '{"Authorization": "Bearer {{token}}"}',
      help: "Un objet JSON, un en-tête par ligne.",
    },
    { key: "body", label: "Body", type: "textarea" },
    {
      key: "timeout",
      label: "Timeout (secondes)",
      type: "number",
      help: "Passé ce délai, l'étape échoue avec l'erreur cURL au lieu de bloquer le run.",
    },
  ],
  delay: [{ key: "delay_seconds", label: "Delay (secondes)", type: "number", placeholder: "60" }],
};

function mockStepTypes(type: keyof typeof SCHEMAS) {
  vi.mocked(stepTypesApi.list).mockResolvedValue({
    data: [{ type, fields: SCHEMAS[type] }],
    meta: { count: 1, custom: 0, datasets: [] },
  } as never);
}

// `stepTypesApi.list` is the only network call these tests need; the rest of
// the client is left alone so the panel keeps its real behaviour.
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();

  return {
    ...actual,
    stepTypesApi: { list: vi.fn(async () => ({ data: [], meta: { count: 0, custom: 0 } })) },
    webhooksApi: { ...actual.webhooksApi, list: vi.fn(async () => ({ data: [] })) },
    integrationsApi: { ...actual.integrationsApi, list: vi.fn(async () => ({ data: [] })) },
  };
});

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
  it("renders the fields the http_request runner declares", async () => {
    mockStepTypes("http_request");
    renderPanel("http_request");

    expect(await screen.findByText("URL")).toBeInTheDocument();
    expect(screen.getByText("Headers (JSON)")).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
    expect(screen.getByText("Timeout (secondes)")).toBeInTheDocument();
    expect(screen.queryByText("Delay (secondes)")).not.toBeInTheDocument();
  });

  it("says what the field expects, and a preset fills it (#53)", async () => {
    mockStepTypes("http_request");
    renderPanel("http_request");

    // The help text comes from the runner, not from the client.
    expect(await screen.findByText(/un en-tête par ligne/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "GitHub : mon profil" }));

    expect(screen.getByDisplayValue("https://api.github.com/user")).toBeInTheDocument();
    expect(screen.getByDisplayValue('{"Authorization": "Bearer {{token}}"}')).toBeInTheDocument();
  });

  it("keeps the raw JSON escape hatch beside the generated form (#53)", async () => {
    mockStepTypes("http_request");
    renderPanel("http_request");

    fireEvent.click(await screen.findByRole("button", { name: /config brute/i }));

    // the raw editor is what lets a key the form does not surface survive
    expect(screen.getByDisplayValue("{}")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /revenir au formulaire/i })).toBeInTheDocument();
  });

  it("renders the delay field for a delay step and no HTTP field", async () => {
    mockStepTypes("delay");
    renderPanel("delay");

    expect(await screen.findByText("Delay (secondes)")).toBeInTheDocument();
    expect(screen.queryByText("Headers (JSON)")).not.toBeInTheDocument();
    expect(screen.queryByText("URL")).not.toBeInTheDocument();
  });

  it("falls back to the raw editor when the instance describes nothing for the type", async () => {
    // No schema for this type: the panel must not invent fields, and must let the
    // author write the config by hand rather than show an empty form.
    renderPanel("custom_runner");

    expect(await screen.findByDisplayValue("{}")).toBeInTheDocument();
  });
});
