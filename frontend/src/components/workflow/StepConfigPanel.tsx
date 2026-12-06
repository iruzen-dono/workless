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
  "trigger",
  "webhook",
  "http_request",
  "condition",
  "delay",
  "email",
  "email_send",
  "discord_message",
  "slack_message",
  "telegram_message",
  "schedule",
  "database_query",
  "sub_workflow",
  "file_upload",
  "transform",
  "code",
  "error_handler",
  "approval",
  "loop",
  "ai",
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
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Nom du déclencheur" },
        { key: "webhook_url", label: "Webhook URL", type: "text", placeholder: "https://..." },
      ];
    case "http_request":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "HTTP Request" },
        {
          key: "method",
          label: "Method",
          type: "select",
          help: "GET reads, POST creates, PUT/PATCH updates, DELETE removes. The server sends the request, not your browser.",
          options: [
            { label: "GET", value: "GET" },
            { label: "POST", value: "POST" },
            { label: "PUT", value: "PUT" },
            { label: "DELETE", value: "DELETE" },
          ],
        },
        {
          key: "url",
          label: "URL",
          type: "text",
          placeholder: "https://api.example.com/endpoint",
          help: "The full address, called by the Workless server (not by your browser). It must be reachable from the backend container; private and loopback addresses are refused.",
        },
        {
          key: "headers",
          label: "Headers (JSON)",
          type: "textarea",
          placeholder: '{"Authorization": "Bearer {{token}}"}',
          help: 'A JSON object, one header per line. {{field}} is replaced by the value the previous step produced.',
        },
        {
          key: "body",
          label: "Body",
          type: "textarea",
          placeholder: '{"key": "{{value}}"}',
          help: "Sent as-is with POST, PUT, PATCH and DELETE. {{field}} is interpolated here too.",
        },
        {
          key: "timeout",
          label: "Timeout (seconds)",
          type: "number",
          placeholder: "30",
          help: "Past this, the step fails with the cURL error instead of hanging the run.",
        },
      ];
    case "condition":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Condition" },
        { key: "field", label: "Field", type: "text", placeholder: "data.status" },
        {
          key: "operator",
          label: "Operator",
          type: "select",
          options: [
            { label: "==", value: "==" },
            { label: "!=", value: "!=" },
            { label: ">", value: ">" },
            { label: "<", value: "<" },
            { label: "contains", value: "contains" },
          ],
        },
        { key: "value", label: "Value", type: "text", placeholder: "active" },
      ];
    case "delay":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Delay" },
        { key: "delay_seconds", label: "Delay (seconds)", type: "number", placeholder: "60" },
      ];
    case "email":
    case "email_send":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Send Email" },
        { key: "to", label: "To", type: "text", placeholder: "user@example.com" },
        { key: "subject", label: "Subject", type: "text", placeholder: "Hello!" },
        { key: "body", label: "Body", type: "textarea", placeholder: "Email content..." },
      ];
    case "discord_message":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Discord message" },
        { key: "webhook_url", label: "Webhook URL", type: "text", placeholder: "https://discord.com/api/webhooks/…" },
        { key: "content", label: "Message", type: "textarea", placeholder: "Deploy {{status}} terminé." },
        { key: "username", label: "Bot name", type: "text", placeholder: "(optional) Workless" },
      ];
    case "slack_message":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Slack message" },
        { key: "webhook_url", label: "Webhook URL", type: "text", placeholder: "https://hooks.slack.com/services/…" },
        { key: "text", label: "Message", type: "textarea", placeholder: "Deploy {{status}} terminé." },
        { key: "channel", label: "Channel override", type: "text", placeholder: "(optional) #alerts" },
      ];
    case "telegram_message":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Telegram message" },
        { key: "bot_token", label: "Bot token", type: "password", placeholder: "123456:ABC… (or TELEGRAM_BOT_TOKEN)" },
        { key: "chat_id", label: "Chat ID", type: "text", placeholder: "-1001234567890" },
        { key: "text", label: "Message", type: "textarea", placeholder: "Deploy {{status}} terminé." },
        {
          key: "parse_mode",
          label: "Parse mode",
          type: "select",
          options: [
            { label: "Plain text", value: "" },
            { label: "HTML", value: "HTML" },
            { label: "Markdown", value: "Markdown" },
            { label: "MarkdownV2", value: "MarkdownV2" },
          ],
        },
      ];
    case "database_query":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Database query" },
        {
          key: "dataset",
          label: "Dataset",
          type: "select",
          help: "Your workspace's rows of that table. Free SQL is not offered here: the engine writes the query so it cannot read another workspace.",
          options: (datasets.length > 0 ? datasets : ["executions", "workflows", "steps"]).map((name) => ({
            label: name,
            value: name,
          })),
        },
        { key: "limit", label: "Row limit", type: "number", placeholder: "100", help: "Capped at 1000 by the runner." },
      ];
    case "sub_workflow":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Run sub-workflow" },
        { key: "workflow_id", label: "Workflow ID", type: "number", placeholder: "12" },
        { key: "workflow", label: "…or workflow name", type: "text", placeholder: "Send invoice" },
        { key: "max_depth", label: "Max nesting depth", type: "number", placeholder: "3" },
      ];
    case "file_upload":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Write file" },
        { key: "disk", label: "Disk", type: "text", placeholder: "local" },
        { key: "path", label: "Path", type: "text", placeholder: "exports/report.csv" },
        { key: "filename", label: "Filename (if path ends with /)", type: "text", placeholder: "report.csv" },
        { key: "content", label: "Content", type: "textarea", placeholder: "{{response}}" },
        {
          key: "base64",
          label: "Content is base64",
          type: "select",
          options: [
            { label: "No", value: "" },
            { label: "Yes", value: "1" },
          ],
        },
      ];
    case "transform":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Transform" },
        {
          key: "operation",
          label: "Operation",
          type: "select",
          help: "What to do with the value. The next step reads the result under `result`.",
          options: [
            { label: "Read a field", value: "json_path" },
            { label: "Concatenate fields", value: "concat" },
            { label: "Format a template", value: "format" },
            { label: "Uppercase", value: "upper" },
            { label: "Lowercase", value: "lower" },
            { label: "Trim", value: "trim" },
            { label: "Prefix and suffix", value: "prefix_suffix" },
          ],
        },
        { key: "source_field", label: "Source field", type: "text", placeholder: "data.name" },
        { key: "fields", label: "Fields to join (concat only)", type: "text", placeholder: "first_name, last_name" },
        { key: "separator", label: "Separator (concat only)", type: "text", placeholder: ", " },
        { key: "template", label: "Template (format only)", type: "text", placeholder: "Hello {{name}}" },
        { key: "prefix", label: "Prefix (prefix_suffix only)", type: "text", placeholder: "Invoice " },
        { key: "suffix", label: "Suffix (prefix_suffix only)", type: "text", placeholder: " €" },
      ];
    case "code":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Code" },
        { key: "code", label: "Code", type: "textarea", placeholder: "// Write your JavaScript code here" },
        { key: "timeout", label: "Timeout (seconds)", type: "number", placeholder: "5" },
      ];
    case "error_handler":
      // The runner reads no config: it reports the failure it was routed. The
      // old selects wrote keys nothing ever read.
      return [{ key: "label", label: "Label", type: "text", placeholder: "Error Handler" }];
    case "approval":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Approval step" },
        { key: "message", label: "Message", type: "textarea", placeholder: "Message to reviewer..." },
        {
          key: "approval_options",
          label: "Approval Options",
          type: "select",
          options: [
            { label: "Single approver", value: "single" },
            { label: "Any approver", value: "any" },
            { label: "All approvers", value: "all" },
          ],
        },
      ];
    case "loop":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Loop" },
        { key: "max_iterations", label: "Max Iterations", type: "number", placeholder: "3" },
        { key: "condition_field", label: "Exit Condition Field", type: "text", placeholder: "(optional) e.g. data.status" },
        {
          key: "condition_operator",
          label: "Exit Condition Operator",
          type: "select",
          options: [
            { label: "None", value: "" },
            { label: "==", value: "==" },
            { label: "!=", value: "!=" },
            { label: ">", value: ">" },
            { label: "<", value: "<" },
          ],
        },
        { key: "condition_value", label: "Exit Condition Value", type: "text", placeholder: "(optional) e.g. done" },
      ];
    case "ai":
      return [
        { key: "label", label: "Label", type: "text", placeholder: "AI step" },
        {
          key: "provider",
          label: "Provider",
          type: "select",
          options: [
            { label: "OpenAI", value: "openai" },
            { label: "Anthropic", value: "anthropic" },
            { label: "Ollama (Local)", value: "ollama" },
          ],
        },
        { key: "model", label: "Model", type: "text", placeholder: "gpt-4o-mini" },
        { key: "system", label: "System Prompt", type: "textarea", placeholder: "(optional) You are a helpful assistant..." },
        { key: "prompt", label: "Prompt", type: "textarea", placeholder: "Use {{field}} or {{input}} to inject data from previous steps" },
        { key: "api_key", label: "API Key", type: "password", placeholder: "sk-... (or set OPENAI_API_KEY in .env)" },
        { key: "base_url", label: "Base URL", type: "text", placeholder: "(optional) https://api.openai.com/v1" },
        { key: "temperature", label: "Temperature", type: "number", placeholder: "0.7" },
        { key: "max_tokens", label: "Max Tokens", type: "number", placeholder: "1024" },
        { key: "timeout", label: "Timeout (seconds)", type: "number", placeholder: "60" },
      ];
    default:
      return [
        { key: "label", label: "Label", type: "text", placeholder: "Step label" },
      ];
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
          <div className="rounded-none border border-ok/30 bg-ok/12 px-3 py-2 text-xs text-ok">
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
                  className="w-full h-9 rounded-none border border-rule-strong bg-raised px-3 py-1 text-sm text-paper appearance-none focus:outline-none focus:ring-1 focus:border-signal"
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
                className={`w-full rounded-none border border-rule-strong bg-raised px-3 py-2 text-sm text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal resize-y ${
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
        {hasHandWrittenForm && (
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
              className="w-full min-h-[140px] rounded-none border border-rule-strong bg-raised px-3 py-2 text-sm font-mono text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal resize-y"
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
          <div className="rounded-none border border-rule bg-ground/40 p-3">
            <p className="text-xs text-muted leading-relaxed">
              The code runs in a sandboxed Node.js VM. Use <code className="text-paper font-mono text-[11px] bg-raised px-1">return</code> to output data. Input is available in <code className="text-paper font-mono text-[11px] bg-raised px-1">input</code> object.
            </p>
          </div>
        )}
        {stepType === "ai" && (
          <div className="rounded-none border border-rule bg-ground/40 p-3">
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
                  className="w-full h-9 rounded-none border border-rule-strong bg-raised px-3 py-1 text-sm text-paper appearance-none focus:outline-none focus:ring-1 focus:border-signal"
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
                        <code className="flex-1 rounded-none border border-rule-strong bg-raised px-3 py-2 text-xs text-paper font-mono truncate">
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

                    {/* Status */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted">Statut</span>
                      <span
                        className={`text-xs font-semibold flex items-center gap-1 ${
                          webhook.is_active ? "text-ok" : "text-brick"
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-none ${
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
                  <div className="rounded-none border border-rule bg-surface p-3">
                    <p className="text-xs text-faint text-center">
                      {webhooksData ? (
                        <>
                          Aucun webhook configuré pour ce step.
                          <br />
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
                            Créer un webhook
                          </Button>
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
