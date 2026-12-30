"use client";

import { useState } from "react";
import { X, Trash2, Save, ChevronDown, ShieldAlert, Copy, RotateCcw, Power, PowerOff, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Node } from "@xyflow/react";
import { useParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { integrationsApi, stepTypesApi, webhooksApi } from "@/lib/api";
import { toast } from "sonner";
import CronField from "./CronField";
import { nodeInk } from "@/lib/node-ink";
import { formatDuration } from "@/lib/format";

interface ConfigField {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "textarea" | "keyvalue" | "password";
  options?: { label: string; value: string }[];
  placeholder?: string;
  /** One sentence under the input: what goes here, where it comes from. */
  help?: string;
}

/**
 * Filled-in examples for the step that asks the most open questions. A preset
 * only writes the keys it knows, so it never erases what is already typed.
 */
const HTTP_PRESETS: { label: string; config: Record<string, unknown> }[] = [
  {
    label: "GitHub : mon profil",
    config: {
      method: "GET",
      url: "https://api.github.com/user",
      headers: '{"Authorization": "Bearer {{token}}"}',
    },
  },
  {
    label: "Slack webhook",
    config: {
      method: "POST",
      url: "https://hooks.slack.com/services/XXX/YYY/ZZZ",
      headers: '{"Content-Type": "application/json"}',
      body: '{"text": "{{message}}"}',
    },
  },
  {
    label: "POST JSON",
    config: {
      method: "POST",
      url: "https://api.example.com/hook",
      headers: '{"Content-Type": "application/json"}',
      body: '{"value": "{{input}}"}',
    },
  },
];

/**
 * Types this panel draws a form for.
 *
 * A runner registered in `config/workless.php` is executable and valid on a
 * workflow, but the panel has no idea which keys it reads. Guessing a form is
 * how a field ends up writing `content` into a runner that expects `text`, so
 * unknown types get a raw JSON editor: explicit, and impossible to get wrong
 * silently.
 */
export const KNOWN_STEP_TYPES = new Set([
  // Triggers are not runners: the schedule field is a cron widget and a webhook
  // gets its URL from the engine. `database_query` lists datasets that only the
  // server knows. Everything else describes itself through `GET /api/steps/types`.
  "schedule",
  "trigger",
  "webhook",
  "database_query",
]);

/**
 * The fields a hand-written form draws for one type.
 *
 * `datasets` comes from `GET /api/steps/types`: the list belongs to the runner,
 * not to the client, and a dataset the runner does not know is refused at run
 * time — better to offer the three it does.
 */
export function getFieldsForStepType(stepType: string, datasets: string[] = []): ConfigField[] {
  switch (stepType) {
    case "schedule":
      // The cron itself is drawn by <CronField> below: a frequency, a time and
      // a plain sentence beat five fields of punctuation nobody reads.
      return [{ key: "label", label: "Label", type: "text", placeholder: "Chaque matin" }];
    case "trigger":
    case "webhook":
      // The URL is not a field: the engine mints it when the trigger is created,
      // and the block below this form shows it with a copy button. A text input
      // here only invited people to type the wrong thing into it.
      return [{ key: "label", label: "Label", type: "text", placeholder: "Nom du déclencheur" }];
    case "database_query":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Database query" },
        {
          key: "dataset",
          label: "Dataset",
          type: "select",
          help: "Les lignes de cette table dans votre workspace. Le SQL libre n'est pas proposé ici : le moteur écrit la requête, donc il ne peut pas lire un autre workspace.",
          options: (datasets.length > 0 ? datasets : ["executions", "workflows", "steps"]).map((name) => ({
            label: name,
            value: name,
          })),
        },
        { key: "limit", label: "Row limit", type: "number", placeholder: "100", help: "Plafonné à 1000 par le runner." },
      ];
    default:
      return [{ key: "label", label: "Label", type: "text", placeholder: "Step label" }];
  }
}

interface StepConfigPanelProps {
  node: Node;
  onClose: () => void;
  onDelete: (id: string) => void;
  onApply: (id: string, config: Record<string, unknown>) => void;
  onLabelChange: (id: string, label: string) => void;
}

export default function StepConfigPanel({
  node,
  onClose,
  onDelete,
  onApply,
  onLabelChange,
}: StepConfigPanelProps) {
  const stepType = (node.data?.stepType as string) || "action";
  const existingConfig = (node.data?.config as Record<string, unknown>) || {};
  const workflowId = Number(useParams().id);

  const [config, setConfig] = useState<Record<string, unknown>>({ ...existingConfig });
  const [label, setLabel] = useState((node.data?.label as string) || "");
  // Types the switch below draws field by field. Everything else — `agent`, or a
  // runner registered in configuration — is described by its runner
  // (DescribesConfig) or edited as raw JSON.
  const hasHandWrittenForm = KNOWN_STEP_TYPES.has(stepType);
  const isCustomStep = !hasHandWrittenForm;

  // The schema comes from the runner, not from a copy in the client.
  const { data: stepTypesData } = useQuery({
    queryKey: ["step-types"],
    queryFn: () => stepTypesApi.list(),
    // `database_query` needs the dataset names the runner accepts, which travel
    // in this same payload's meta.
    enabled: isCustomStep || stepType === "database_query",
    staleTime: 60_000,
  });
  const declaredFields = getFieldsForStepType(stepType, stepTypesData?.meta?.datasets ?? []);
  const describedFields: ConfigField[] = (
    stepTypesData?.data.find((entry) => entry.type === stepType)?.fields ?? []
  ).map((field) => ({
    key: field.key,
    label: field.required ? `${field.label} *` : field.label,
    type: field.type,
    placeholder: field.placeholder,
    options: field.options,
    help: field.help,
  }));
  const fields =
    hasHandWrittenForm || describedFields.length === 0
      ? declaredFields
      : [{ key: "label", label: "Label", type: "text" as const, placeholder: "Step label" }, ...describedFields];
  // A hand-written form covers the keys it knows; the raw editor stays one click
  // away so a configuration the form does not surface is not lost.
  const [showRawEditor, setShowRawEditor] = useState(false);
  const showsJsonEditor =
    (!hasHandWrittenForm && describedFields.length === 0) || showRawEditor;
  // A form exists when the type is hand-written here or when a runner described
  // it. The raw editor must stay reachable beside either: a key the form does
  // not surface would otherwise be unreachable from the canvas.
  const hasForm = hasHandWrittenForm || describedFields.length > 0;
  const [rawConfig, setRawConfig] = useState(() => JSON.stringify(existingConfig, null, 2));
  const [rawError, setRawError] = useState<string | null>(null);
  const [loadedNodeId, setLoadedNodeId] = useState(node.id);
  const [regenerateConfirm, setRegenerateConfirm] = useState(false);

  // Webhook data
  const nodeId = Number(node.id);

  const { data: webhooksData } = useQuery({
    queryKey: ["webhooks", workflowId, nodeId],
    queryFn: () => webhooksApi.list(workflowId),
    enabled: stepType === "webhook" && !!workflowId,
  });

  const webhook = Array.isArray(webhooksData?.data)
    ? webhooksData.data.find((wh) => wh.step_id === nodeId)
    : undefined;

  const toggleMutation = useMutation({
    mutationFn: () => webhooksApi.toggle(webhook!.id),
    onSuccess: () => {
      toast.success("Webhook " + (webhook?.is_active ? "désactivé" : "activé"));
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  const regenerateMutation = useMutation({
    mutationFn: () => webhooksApi.regenerate(webhook!.id),
    onSuccess: () => {
      toast.success("Token regénéré");
      setRegenerateConfirm(false);
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  // The secret is returned once, when it is set. Keep it in local state so the
  // panel can show it immediately, and remember which mode we are in without
  // refetching (the query does not invalidate itself).
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [signatureEnabled, setSignatureEnabled] = useState<boolean | null>(null);
  const signatureOn = signatureEnabled ?? webhook?.signature_enabled ?? false;

  const secretMutation = useMutation({
    mutationFn: (secret: string | null) => webhooksApi.setSecret(webhook!.id, secret),
    onSuccess: (res, secret) => {
      setSignatureEnabled(secret !== null);
      setRevealedSecret(secret === null ? null : res.data?.secret ?? secret);
      toast.success(secret === null ? "Signature retirée" : "Secret généré");
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  // Mirrors IntegrationResolver on the server: the step can leave its
  // credential fields empty when the workspace connected the matching service.
  const INTEGRATION_FOR_STEP: Record<string, string> = {
    slack_message: "slack",
    discord_message: "discord",
    telegram_message: "telegram",
    email: "smtp",
    email_send: "smtp",
  };
  const integrationType =
    stepType === "ai"
      ? String((config.provider as string) || "openai")
      : INTEGRATION_FOR_STEP[stepType];

  const { data: integrationsData } = useQuery({
    queryKey: ["integrations"],
    queryFn: () => integrationsApi.list(),
    enabled: !!integrationType,
  });

  const connectedIntegration = integrationType
    ? (integrationsData?.data || []).find((item) => item.type === integrationType)
    : undefined;

  const baseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const webhookUrl = webhook ? `${baseUrl.replace(/\/api$/, "")}/api/webhook/${webhook.token}` : "";

  // Reset the local draft when the panel is pointed at another node. Adjusting
  // state during render (React's "derive state from props" pattern) avoids the
  // extra render pass a setState-in-effect would trigger.
  if (loadedNodeId !== node.id) {
    setLoadedNodeId(node.id);
    setConfig({ ...existingConfig });
    setLabel((node.data?.label as string) || "");
    setRawConfig(JSON.stringify(existingConfig, null, 2));
    setRawError(null);
    setShowRawEditor(false);
  }

  // Applied on blur, not on every keystroke: intermediate JSON is invalid, and
  // clearing the config each time a bracket is open would fight the user.
  const commitRawConfig = () => {
    try {
      const parsed = JSON.parse(rawConfig || "{}");
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        setRawError("Config must be a JSON object.");
        return;
      }
      setConfig(parsed as Record<string, unknown>);
      setRawError(null);
    } catch (err) {
      setRawError((err as Error).message);
    }
  };

  const handleApply = () => {
    onLabelChange(node.id, label);
    onApply(node.id, config);
    onClose();
  };

  const handleDelete = () => {
    onDelete(node.id);
    onClose();
  };

  const updateConfig = (key: string, value: unknown) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const typeDisplayName = stepType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div className="w-80 border-l border-rule bg-surface flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-rule">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-paper truncate">
            Configurer {label || typeDisplayName}
          </h3>
          <p className="text-xs text-faint truncate flex items-center gap-1">
            {stepType === "error_handler" && <ShieldAlert className="h-3 w-3 text-orange-400" />}
            {typeDisplayName}
          </p>
          {typeof node.data?.executionStatus === "string" && (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-faint">
              <span
                className="h-1.5 w-1.5 rounded-md"
                style={{ backgroundColor: nodeInk(node.data.executionStatus as string) }}
                aria-hidden="true"
              />
              {node.data.executionStatus as string}
              {typeof node.data?.runDurationMs === "number" && (
                <span className="font-mono tabular-nums">
                  · {formatDuration(node.data.runDurationMs as number)}
                </span>
              )}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0 text-faint hover:text-paper"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Fields */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {connectedIntegration && (
          <div className="rounded-md border border-ok/30 bg-ok/12 px-3 py-2 text-xs text-ok">
            Intégration <span className="font-semibold">{connectedIntegration.type}</span> connectée —
            laisse les champs d&apos;identifiants vides pour l&apos;utiliser.
          </div>
        )}
        {stepType === "schedule" && (
          <CronField
            value={String(config.cron ?? "")}
            onChange={(cron) => updateConfig("cron", cron)}
          />
        )}
        {stepType === "http_request" && !showsJsonEditor && (
          <div>
            <p className="text-xs font-medium text-muted mb-1.5">Start from an example</p>
            <div className="flex flex-wrap gap-1.5">
              {HTTP_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setConfig({ ...config, ...preset.config })}
                  className="text-[11px] px-2 py-1 border border-rule-strong text-muted hover:text-paper hover:border-rule"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {fields.map((field) => (
          <div key={field.key}>
            <label className="block text-xs font-medium text-muted mb-1.5">
              {field.label}
            </label>
            {field.type === "select" ? (
              <div className="relative">
                <select
                  className="w-full h-9 rounded-md border border-rule-strong bg-raised px-3 py-1 text-sm text-paper appearance-none focus:outline-none focus:ring-1 focus:border-signal"
                  value={(config[field.key] as string) || ""}
                  onChange={(e) => updateConfig(field.key, e.target.value)}
                >
                  <option value="">Select...</option>
                  {field.options?.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-faint pointer-events-none" />
              </div>
            ) : field.type === "textarea" ? (
              <textarea
                className={`w-full rounded-md border border-rule-strong bg-raised px-3 py-2 text-sm text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal resize-y ${
                  field.key === "code" ? "font-mono min-h-[300px]" : "min-h-[80px]"
                }`}
                rows={field.key === "code" ? 15 : undefined}
                placeholder={field.placeholder}
                value={(config[field.key] as string) || ""}
                onChange={(e) => updateConfig(field.key, e.target.value)}
              />
            ) : field.type === "number" ? (
              <Input
                type="number"
                className="bg-raised border-rule-strong text-paper placeholder:text-faint"
                placeholder={field.placeholder}
                value={(config[field.key] as string) || ""}
                onChange={(e) => updateConfig(field.key, e.target.value)}
              />
            ) : field.type === "keyvalue" ? (
              <Input
                className="bg-raised border-rule-strong text-paper placeholder:text-faint"
                placeholder={field.placeholder}
                value={(config[field.key] as string) || ""}
                onChange={(e) => updateConfig(field.key, e.target.value)}
              />
            ) : field.type === "password" ? (
              <Input
                type="password"
                autoComplete="new-password"
                className="bg-raised border-rule-strong text-paper placeholder:text-faint"
                placeholder={field.placeholder}
                value={(config[field.key] as string) || ""}
                onChange={(e) => updateConfig(field.key, e.target.value)}
              />
            ) : (
              <Input
                className="bg-raised border-rule-strong text-paper placeholder:text-faint"
                placeholder={field.placeholder}
                value={field.key === "label" ? label : ((config[field.key] as string) || "")}
                onChange={(e) => {
                  if (field.key === "label") {
                    setLabel(e.target.value);
                  } else {
                    updateConfig(field.key, e.target.value);
                  }
                }}
              />
            )}
            {field.help && (
              <p className="mt-1 text-[11px] leading-snug text-faint">{field.help}</p>
            )}
          </div>
        ))}
        {hasForm && (
          <button
            type="button"
            onClick={() => {
              if (!showRawEditor) {
                setRawConfig(JSON.stringify(config, null, 2));
              } else {
                commitRawConfig();
              }
              setShowRawEditor(!showRawEditor);
            }}
            className="self-start text-[11px] text-faint underline underline-offset-2 hover:text-paper"
          >
            {showRawEditor ? "Revenir au formulaire" : "Éditer la config brute (JSON)"}
          </button>
        )}
        {showsJsonEditor && (
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">
              Config (JSON)
            </label>
            <textarea
              className="w-full min-h-[140px] rounded-md border border-rule-strong bg-raised px-3 py-2 text-sm font-mono text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal resize-y"
              value={rawConfig}
              onChange={(e) => setRawConfig(e.target.value)}
              onBlur={commitRawConfig}
              spellCheck={false}
            />
            {rawError && (
              <p className="mt-1 text-xs text-brick font-mono break-all">{rawError}</p>
            )}
            <p className="mt-1.5 text-xs text-faint leading-relaxed">
              <span className="font-mono text-muted">{stepType}</span> is registered on the
              server and does not describe its config, so it is edited as raw JSON. See{" "}
              <span className="font-mono text-muted">docs/steps.md</span>.
            </p>
          </div>
        )}
        {stepType === "code" && (
          <div className="rounded-md border border-rule bg-ground/40 p-3">
            <p className="text-xs text-muted leading-relaxed">
              The code runs in a sandboxed Node.js VM. Use <code className="text-paper font-mono text-[11px] bg-raised px-1">return</code> to output data. Input is available in <code className="text-paper font-mono text-[11px] bg-raised px-1">input</code> object.
            </p>
          </div>
        )}
        {stepType === "ai" && (
          <div className="rounded-md border border-rule bg-ground/40 p-3">
            <p className="text-xs text-muted leading-relaxed">
              The reply is stored as <code className="text-paper font-mono text-[11px] bg-raised px-1">response</code> for the next steps. Interpolate upstream data with <code className="text-paper font-mono text-[11px] bg-raised px-1">{"{{field}}"}</code> or the whole payload with <code className="text-paper font-mono text-[11px] bg-raised px-1">{"{{input}}"}</code>. Ollama runs locally, no key required.
            </p>
          </div>
        )}

        {!["trigger", "webhook", "schedule"].includes(stepType) && (
          <div className="border-t border-rule pt-4 space-y-3">
            <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
              Retry on failure
            </h4>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                className="accent-signal"
                checked={config.retry_on_fail === true || config.retry_on_fail === "true"}
                onChange={(e) => updateConfig("retry_on_fail", e.target.checked)}
              />
              Retry this step when it fails
            </label>
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">If it still fails</label>
              <div className="relative">
                <select
                  className="w-full h-9 rounded-md border border-rule-strong bg-raised px-3 py-1 text-sm text-paper appearance-none focus:outline-none focus:ring-1 focus:border-signal"
                  value={(config.on_error as string) || (config.continue_on_fail ? "continue" : "stop")}
                  onChange={(e) => updateConfig("on_error", e.target.value)}
                >
                  <option value="stop">Stop the execution</option>
                  <option value="continue">Continue with the error in _error</option>
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-faint pointer-events-none" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Max tries (1-5)</label>
                <Input
                  type="number"
                  min={1}
                  max={5}
                  className="bg-raised border-rule-strong text-paper"
                  placeholder="3"
                  value={(config.max_tries as string) || ""}
                  onChange={(e) => updateConfig("max_tries", e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Wait (ms)</label>
                <Input
                  type="number"
                  min={0}
                  max={5000}
                  className="bg-raised border-rule-strong text-paper"
                  placeholder="1000"
                  value={(config.wait_between_tries as string) || ""}
                  onChange={(e) => updateConfig("wait_between_tries", e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Webhook Info */}
        {stepType === "webhook" && (
              <div className="border-t border-rule pt-4 mt-2 space-y-3">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Webhook
                </h4>

                {webhook ? (
                  <>
                    {/* URL */}
                    <div>
                      <label className="block text-xs font-medium text-muted mb-1.5">
                        URL
                      </label>
                      <div className="flex gap-1">
                        <code className="flex-1 rounded-md border border-rule-strong bg-raised px-3 py-2 text-xs text-paper font-mono truncate">
                          {webhookUrl}
                        </code>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 shrink-0 text-muted hover:text-paper"
                          onClick={() => {
                            navigator.clipboard.writeText(webhookUrl);
                            toast.success("URL copiée");
                          }}
                          title="Copier l'URL"
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] leading-snug text-faint">
                        Envoyez-y un JSON : le trigger le passe tel quel à la première étape
                        (donc <code className="font-mono text-paper">{"{{text}}"}</code> lit le
                        champ <code className="font-mono text-paper">text</code>).
                      </p>
                      <pre className="overflow-x-auto border border-rule bg-raised px-2 py-1.5 font-mono text-[10px] leading-relaxed text-muted">
                        {`curl -X POST ${webhookUrl} \\\n  -H "Content-Type: application/json" \\\n  -d '{"text": "votre texte"}'`}
                      </pre>
                      {/* Signature: opt-in, because an unguessable token in the URL
                          is already enough to start testing. */}
                      <div className="space-y-1.5 border-t border-rule pt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-muted">Signature</span>
                          <span
                            className={`font-mono text-[10px] uppercase tracking-wider ${
                              signatureOn ? "text-signal-text" : "text-faint"
                            }`}
                          >
                            {signatureOn ? "requise" : "non"}
                          </span>
                        </div>

                        {signatureOn ? (
                          <>
                            <p className="text-[11px] leading-snug text-faint">
                              Chaque appel doit porter{" "}
                              <code className="font-mono text-paper">
                                X-Workless-Signature: sha256=HMAC_SHA256(corps brut, secret)
                              </code>
                              . Sans elle, 401.
                            </p>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="px-0 h-auto text-[11px] text-faint hover:text-brick"
                              disabled={secretMutation.isPending}
                              onClick={() => secretMutation.mutate(null)}
                            >
                              Retirer la signature
                            </Button>
                          </>
                        ) : (
                          <>
                            <p className="text-[11px] leading-snug text-faint">
                              Ouvert par URL : le jeton fait 32 caractères, donc c&apos;est
                              déjà difficile à deviner. Générez un secret si cette URL circule.
                            </p>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-[11px]"
                              disabled={secretMutation.isPending}
                              onClick={() => {
                                const bytes = new Uint8Array(24);
                                crypto.getRandomValues(bytes);
                                const secret = Array.from(bytes)
                                  .map((b) => b.toString(16).padStart(2, "0"))
                                  .join("");
                                secretMutation.mutate(secret);
                              }}
                            >
                              Générer un secret
                            </Button>
                          </>
                        )}

                        {revealedSecret && (
                          <div className="space-y-1 border border-signal/40 bg-signal/5 px-2 py-1.5">
                            <p className="text-[11px] leading-snug text-signal-text">
                              Copiez-le maintenant : il n&apos;est plus affiché ensuite.
                            </p>
                            <div className="flex items-center gap-1">
                              <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-paper">
                                {revealedSecret}
                              </code>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 shrink-0"
                                onClick={() => {
                                  navigator.clipboard.writeText(revealedSecret);
                                  toast.success("Secret copié");
                                }}
                              >
                                <Copy className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Status */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted">Statut</span>
                      <span
                        className={`text-xs font-semibold flex items-center gap-1 ${
                          webhook.is_active ? "text-ok" : "text-brick"
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-md ${
                            webhook.is_active ? "bg-ok" : "bg-brick"
                          }`}
                        />
                        {webhook.is_active ? "Actif" : "Inactif"}
                      </span>
                    </div>

                    {/* Toggle button */}
                    <Button
                      variant="outline"
                      size="sm"
                      className={`w-full text-xs ${
                        webhook.is_active
                          ? "border-brick/40 text-brick hover:bg-brick/10"
                          : "border-ok/40 text-ok hover:bg-ok/10"
                      }`}
                      onClick={() => toggleMutation.mutate()}
                      disabled={toggleMutation.isPending}
                    >
                      {webhook.is_active ? (
                        <PowerOff className="h-3.5 w-3.5 mr-1.5" />
                      ) : (
                        <Power className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      {webhook.is_active ? "Désactiver" : "Activer"}
                    </Button>

                    {/* Regenerate token */}
                    {!regenerateConfirm ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full text-xs text-muted hover:text-paper hover:bg-raised"
                        onClick={() => setRegenerateConfirm(true)}
                      >
                        <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                        Regénérer le token
                      </Button>
                    ) : (
                      <div className="flex gap-1">
                        <Button
                          variant="destructive"
                          size="sm"
                          className="flex-1 text-xs"
                          onClick={() => regenerateMutation.mutate()}
                          disabled={regenerateMutation.isPending}
                        >
                          {regenerateMutation.isPending ? (
                            <span className="animate-spin">⟳</span>
                          ) : (
                            <Check className="h-3.5 w-3.5 mr-1" />
                          )}
                          Confirmer
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs text-muted"
                          onClick={() => setRegenerateConfirm(false)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-md border border-rule bg-surface p-3">
                    <p className="text-xs text-faint">
                      {webhooksData ? (
                        <>
                          Aucune URL pour l&apos;instant : elle est créée par le
                          moteur, pas saisie ici. Enregistrez le workflow, puis{" "}
                          <Button
                            variant="link"
                            size="sm"
                            className="text-xs text-signal-text px-0 h-auto"
                            onClick={async () => {
                              try {
                                await webhooksApi.create(workflowId, nodeId);
                                toast.success("Webhook créé");
                              } catch (err) {
                                toast.error(
                                  "Erreur: " +
                                    (err instanceof Error ? err.message : String(err))
                                );
                              }
                            }}
                          >
                            créez le webhook
                          </Button>
                          .
                        </>
                      ) : (
                        "Chargement..."
                      )}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

      {/* Actions */}
      <div className="border-t border-rule p-4 space-y-2">
        <Button
          className="w-full bg-signal hover:bg-signal text-paper"
          onClick={handleApply}
        >
          <Save className="h-4 w-4 mr-2" />
          Appliquer
        </Button>
        <Button
          variant="ghost"
          className="w-full text-brick hover:text-brick hover:bg-brick/10"
          onClick={handleDelete}
        >
          <Trash2 className="h-4 w-4 mr-2" />
          Supprimer
        </Button>
      </div>
    </div>
  );
}
