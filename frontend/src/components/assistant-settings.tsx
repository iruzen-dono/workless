"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { assistantApi } from "@/lib/api";
import type { AssistantBackend, AssistantProbeResult, AssistantSettings, AssistantSettingsPayload } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsAdmin } from "@/lib/use-current-user";

const BACKENDS: { value: AssistantBackend; label: string }[] = [
  { value: "env", label: "Instance" },
  { value: "agent", label: "Agent IA" },
  { value: "api", label: "Clé API" },
];

const AGENT_KINDS = [
  { value: "hermes", label: "Hermes (CLI)" },
  { value: "claude_code", label: "Claude Code (CLI)" },
  { value: "http", label: "Endpoint HTTP (bridge)" },
];

const API_PROVIDERS = [
  { value: "anthropic", label: "Claude — Anthropic" },
  { value: "openai", label: "GPT — OpenAI" },
  { value: "gemini", label: "Gemini — Google" },
  { value: "custom", label: "Custom — compatible OpenAI" },
];

const MODEL_PLACEHOLDER: Record<string, string> = {
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  custom: "le nom exact exposé par le serveur",
};

const field =
  "mt-1 block w-full h-9 rounded-md border border-rule-strong bg-raised px-3 py-1 text-sm text-paper placeholder:text-faint focus:outline-none focus:border-signal";

/**
 * How this workspace powers its Assistant: the instance's configuration, an
 * agent (Hermes, Claude Code, an HTTP bridge), or a provider key (Claude, GPT,
 * Gemini, custom).
 *
 * A key is write-only: the API answers `has_api_key`, never the value — so an
 * empty field keeps the stored one, and the placeholder says so.
 */
export function AssistantSettingsPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ["assistant-settings"],
    queryFn: () => assistantApi.settings(),
  });

  if (isLoading || !data) {
    return (
      <div className="flex max-w-3xl items-center gap-2 border border-rule bg-surface px-4 py-3 text-sm text-faint">
        <Loader2 className="h-4 w-4 animate-spin" />
        Chargement du moteur…
      </div>
    );
  }

  // The form reads its initial values once, from the loaded settings.
  return <SettingsForm key={JSON.stringify(data.data)} settings={data.data} />;
}

function SettingsForm({ settings }: { settings: AssistantSettings }) {
  const queryClient = useQueryClient();
  const isAdmin = useIsAdmin();

  const [backend, setBackend] = useState<AssistantBackend>(settings.backend);
  const [agentKind, setAgentKind] = useState(settings.agent.kind);
  const [agentBinary, setAgentBinary] = useState(settings.agent.binary);
  const [agentBaseUrl, setAgentBaseUrl] = useState(settings.agent.base_url);
  const [agentModel, setAgentModel] = useState(settings.agent.model);
  const [agentKey, setAgentKey] = useState("");
  const [apiProvider, setApiProvider] = useState(settings.api.provider);
  const [apiModel, setApiModel] = useState(settings.api.model);
  const [apiBaseUrl, setApiBaseUrl] = useState(settings.api.base_url);
  const [apiKey, setApiKey] = useState("");
  const [probe, setProbe] = useState<AssistantProbeResult | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["assistant-settings"] });
    queryClient.invalidateQueries({ queryKey: ["assistant"] });
  };

  const save = useMutation({
    mutationFn: (payload: AssistantSettingsPayload) => assistantApi.saveSettings(payload),
    onSuccess: () => {
      setAgentKey("");
      setApiKey("");
      invalidate();
      toast.success("Réglage enregistré.");
    },
    onError: (err: Error) => toast.error("Erreur: " + err.message),
  });

  const test = useMutation({
    mutationFn: (payload: AssistantSettingsPayload) => assistantApi.testSettings(payload),
    onSuccess: (res) => setProbe(res.data),
    onError: (err: Error) => setProbe({ ok: false, latency_ms: 0, error: err.message }),
  });

  const reset = useMutation({
    mutationFn: () => assistantApi.resetSettings(),
    onSuccess: () => {
      invalidate();
      toast.success("Retour à la configuration de l'instance.");
    },
    onError: (err: Error) => toast.error("Erreur: " + err.message),
  });

  const buildPayload = (): AssistantSettingsPayload => {
    const payload: AssistantSettingsPayload = { backend };

    if (backend === "agent") {
      payload.agent = {
        kind: agentKind,
        binary: agentBinary,
        base_url: agentBaseUrl,
        model: agentModel,
        api_key: agentKey,
      };
    }

    if (backend === "api") {
      payload.api = {
        provider: apiProvider,
        api_key: apiKey,
        model: apiModel,
        base_url: apiBaseUrl,
      };
    }

    return payload;
  };

  const submit = () => save.mutate(buildPayload());

  const tryEngine = () => {
    setProbe(null);
    test.mutate(buildPayload());
  };

  const disabled = !isAdmin || save.isPending;

  return (
    <section className="max-w-3xl border border-rule bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-2">
        <p className="eyebrow">Moteur de l&apos;assistant</p>
        {!settings.instance.assistant_enabled && (
          <p className="font-mono text-[11px] text-ochre">
            WORKLESS_ASSISTANT_ENABLED=false sur l&apos;instance
          </p>
        )}
      </div>

      <div className="space-y-4 px-4 py-4">
        <div className="flex flex-wrap gap-2">
          {BACKENDS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setBackend(option.value)}
              disabled={!isAdmin}
              className={`border px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.09em] transition-colors disabled:opacity-50 ${
                backend === option.value
                  ? "border-signal bg-signal text-signal-ink"
                  : "border-rule-strong text-muted hover:bg-raised hover:text-paper"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {backend === "env" && (
          <p className="text-xs leading-relaxed text-muted">
            L&apos;instance décide : agent « {settings.instance.provider} »{" "}
            {settings.instance.agent_enabled
              ? "activé (WORKLESS_AGENT_*)."
              : "désactivé (WORKLESS_AGENT_ENABLED=false)."}{" "}
            Choisissez « Agent IA » ou « Clé API » pour que ce workspace utilise autre chose.
          </p>
        )}

        {backend === "agent" && (
          <div className="space-y-3">
            <label className="block text-xs text-muted">
              Agent
              <select
                className={field}
                value={agentKind}
                onChange={(e) => setAgentKind(e.target.value as AssistantSettings["agent"]["kind"])}
                disabled={disabled}
              >
                {AGENT_KINDS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              {agentKind === "http" ? (
                <label className="block text-xs text-muted">
                  URL du bridge
                  <Input
                    className="mt-1 bg-raised border-rule-strong"
                    placeholder="http://host.docker.internal:8645/v1"
                    value={agentBaseUrl}
                    onChange={(e) => setAgentBaseUrl(e.target.value)}
                    disabled={disabled}
                  />
                </label>
              ) : (
                <label className="block text-xs text-muted">
                  Commande
                  <Input
                    className="mt-1 bg-raised border-rule-strong"
                    placeholder={agentKind === "claude_code" ? "claude" : "hermes"}
                    value={agentBinary}
                    onChange={(e) => setAgentBinary(e.target.value)}
                    disabled={disabled}
                  />
                </label>
              )}

              <label className="block text-xs text-muted">
                Modèle <span className="text-faint">(optionnel)</span>
                <Input
                  className="mt-1 bg-raised border-rule-strong"
                  placeholder="(celui de l'agent)"
                  value={agentModel}
                  onChange={(e) => setAgentModel(e.target.value)}
                  disabled={disabled}
                />
              </label>
            </div>

            {agentKind === "http" && (
              <label className="block text-xs text-muted">
                Clé du bridge <span className="text-faint">(optionnel)</span>
                <Input
                  type="password"
                  autoComplete="off"
                  className="mt-1 bg-raised border-rule-strong"
                  placeholder={
                    settings.agent.has_api_key
                      ? "•••••• (enregistrée — laisser vide pour garder)"
                      : "BRIDGE_TOKEN du bridge"
                  }
                  value={agentKey}
                  onChange={(e) => setAgentKey(e.target.value)}
                  disabled={disabled}
                />
              </label>
            )}
          </div>
        )}

        {backend === "api" && (
          <div className="space-y-3">
            <label className="block text-xs text-muted">
              Fournisseur
              <select
                className={field}
                value={apiProvider}
                onChange={(e) => setApiProvider(e.target.value as AssistantSettings["api"]["provider"])}
                disabled={disabled}
              >
                {API_PROVIDERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-muted">
                Clé API
                <Input
                  type="password"
                  autoComplete="off"
                  className="mt-1 bg-raised border-rule-strong"
                  placeholder={
                    settings.api.has_api_key
                      ? "•••••• (enregistrée — laisser vide pour garder)"
                      : "sk-…"
                  }
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  disabled={disabled}
                />
              </label>

              <label className="block text-xs text-muted">
                Modèle
                <Input
                  className="mt-1 bg-raised border-rule-strong"
                  placeholder={MODEL_PLACEHOLDER[apiProvider] ?? ""}
                  value={apiModel}
                  onChange={(e) => setApiModel(e.target.value)}
                  disabled={disabled}
                />
              </label>
            </div>

            {apiProvider === "custom" && (
              <label className="block text-xs text-muted">
                URL de base
                <Input
                  className="mt-1 bg-raised border-rule-strong"
                  placeholder="http://host.docker.internal:1234/v1"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  disabled={disabled}
                />
              </label>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
          <Button onClick={submit} disabled={disabled}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Enregistrer
          </Button>

          <Button variant="ghost" onClick={tryEngine} disabled={disabled || test.isPending}>
            {test.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Tester
          </Button>

          {settings.backend !== "env" && (
            <Button variant="ghost" onClick={() => reset.mutate()} disabled={disabled}>
              Revenir à l&apos;instance
            </Button>
          )}

          {!isAdmin && (
            <span className="text-xs text-faint">Seul un admin peut modifier ce réglage.</span>
          )}
        </div>

        {probe && (
          <p role="status" className={`text-xs ${probe.ok ? "text-ok" : "text-brick"}`}>
            {probe.ok
              ? `Ça répond (${probe.transport ?? "?"} · ${probe.latency_ms} ms) : ${probe.reply ?? ""}`
              : `Échec : ${probe.error ?? "erreur inconnue"}`}
          </p>
        )}
      </div>
    </section>
  );
}
