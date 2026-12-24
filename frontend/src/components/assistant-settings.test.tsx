import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { assistantApi } from "@/lib/api";
import type { AssistantSettings } from "@/types";
import { AssistantSettingsPanel } from "./assistant-settings";

let isAdmin = true;

vi.mock("@/lib/use-current-user", () => ({ useIsAdmin: () => isAdmin }));

vi.mock("@/lib/api", () => ({
  assistantApi: {
    settings: vi.fn(),
    saveSettings: vi.fn(),
    testSettings: vi.fn(),
    resetSettings: vi.fn(),
  },
}));

const base: AssistantSettings = {
  backend: "env",
  agent: { kind: "hermes", binary: "", base_url: "", model: "", has_api_key: false },
  api: { provider: "anthropic", model: "", base_url: "", has_api_key: false },
  instance: { assistant_enabled: true, agent_enabled: true, provider: "openai-compatible" },
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <AssistantSettingsPanel />
    </QueryClientProvider>
  );
}

describe("AssistantSettingsPanel", () => {
  beforeEach(() => {
    isAdmin = true;
    vi.mocked(assistantApi.settings).mockReset();
    vi.mocked(assistantApi.saveSettings).mockReset().mockResolvedValue({
      message: "Assistant settings saved.",
      data: base,
    });
    vi.mocked(assistantApi.resetSettings).mockReset().mockResolvedValue({ message: "Assistant settings cleared." });
    vi.mocked(assistantApi.testSettings).mockReset();
  });

  it("enregistre une clé API avec son fournisseur et son modèle", async () => {
    vi.mocked(assistantApi.settings).mockResolvedValue({ data: base });

    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Clé API" }));
    fireEvent.change(screen.getByLabelText("Fournisseur"), { target: { value: "openai" } });
    fireEvent.change(screen.getByLabelText("Clé API"), { target: { value: "sk-openai-123" } });
    fireEvent.change(screen.getByLabelText("Modèle"), { target: { value: "gpt-4o-mini" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(assistantApi.saveSettings).toHaveBeenCalledWith({
        backend: "api",
        api: { provider: "openai", api_key: "sk-openai-123", model: "gpt-4o-mini", base_url: "" },
      })
    );
  });

  it("propose Gemini dans la liste et envoie son fournisseur au serveur", async () => {
    vi.mocked(assistantApi.settings).mockResolvedValue({ data: base });

    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Clé API" }));

    const provider = screen.getByLabelText("Fournisseur");
    expect(within(provider).getByRole("option", { name: "Gemini — Google" })).toBeInTheDocument();

    fireEvent.change(provider, { target: { value: "gemini" } });
    expect(screen.getByLabelText("Modèle")).toHaveAttribute("placeholder", "gemini-2.5-flash");

    fireEvent.change(screen.getByLabelText("Clé API"), { target: { value: "***" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(assistantApi.saveSettings).toHaveBeenCalledWith({
        backend: "api",
        api: { provider: "gemini", api_key: "***", model: "", base_url: "" },
      })
    );
  });

  it("laisse le champ clé vide quand une clé est déjà enregistrée, et le serveur garde la sienne", async () => {
    vi.mocked(assistantApi.settings).mockResolvedValue({
      data: { ...base, backend: "api", api: { ...base.api, has_api_key: true, model: "claude-sonnet-4-5" } },
    });

    renderPanel();

    const key = await screen.findByLabelText("Clé API");
    expect(key).toHaveAttribute("placeholder", expect.stringContaining("enregistrée"));

    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => {
      const payload = vi.mocked(assistantApi.saveSettings).mock.calls[0][0];
      expect(payload.backend).toBe("api");
      expect(payload.api?.api_key).toBe("");
    });
  });

  it("propose aussi un agent : Hermes, Claude Code ou un bridge HTTP", async () => {
    vi.mocked(assistantApi.settings).mockResolvedValue({ data: base });

    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Agent IA" }));
    fireEvent.change(screen.getByLabelText("Agent"), { target: { value: "claude_code" } });
    fireEvent.change(screen.getByLabelText("Commande"), { target: { value: "/usr/local/bin/claude" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(assistantApi.saveSettings).toHaveBeenCalledWith({
        backend: "agent",
        agent: {
          kind: "claude_code",
          binary: "/usr/local/bin/claude",
          base_url: "",
          model: "",
          api_key: "",
        },
      })
    );
  });

  it("n'offre le réglage en écriture qu'aux admins", async () => {
    isAdmin = false;
    vi.mocked(assistantApi.settings).mockResolvedValue({ data: base });

    renderPanel();

    expect(await screen.findByRole("button", { name: "Enregistrer" })).toBeDisabled();
    expect(screen.getByText("Seul un admin peut modifier ce réglage.")).toBeInTheDocument();
  });

  it("ramène le workspace à la configuration de l'instance", async () => {
    vi.mocked(assistantApi.settings).mockResolvedValue({
      data: { ...base, backend: "api", api: { ...base.api, has_api_key: true } },
    });

    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Revenir à l'instance" }));

    await waitFor(() => expect(assistantApi.resetSettings).toHaveBeenCalledOnce());
  });

  it("teste le moteur décrit par le formulaire sans l'enregistrer", async () => {
    vi.mocked(assistantApi.settings).mockResolvedValue({ data: base });
    vi.mocked(assistantApi.testSettings).mockResolvedValue({
      data: { ok: true, latency_ms: 42, transport: "anthropic", reply: "ok" },
    });

    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Clé API" }));
    fireEvent.change(screen.getByLabelText("Clé API"), { target: { value: "cle-de-test" } });
    fireEvent.click(screen.getByRole("button", { name: "Tester" }));

    await waitFor(() =>
      expect(assistantApi.testSettings).toHaveBeenCalledWith({
        backend: "api",
        api: { provider: "anthropic", api_key: "cle-de-test", model: "", base_url: "" },
      })
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Ça répond");
    expect(assistantApi.saveSettings).not.toHaveBeenCalled();
  });
});
