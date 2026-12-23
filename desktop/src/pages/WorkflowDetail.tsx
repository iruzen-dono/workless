import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Copy, GitCompare, RefreshCw, Rocket, Trash2 } from "lucide-react";
import { connectionsApi, executionsApi, stepsApi, webhooksApi, workflowsApi } from "../lib/api";
import type {
  Execution,
  Step,
  StepConnection,
  Workflow,
  WorkflowDiffFieldChange,
  WorkflowDiffStepChange,
  WorkflowVersionDiff,
  WorkflowVersionRow,
} from "../lib/types";
import { getServerUrl, getUser } from "../lib/session";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDate, fmtDuration, fmtRelative, statusInk } from "../lib/format";

type WorkflowStatus = Workflow["status"];
type Tab = "steps" | "connections" | "runs" | "versions" | "webhooks" | "settings";

const TABS: { key: Tab; label: string }[] = [
  { key: "steps", label: "Étapes" },
  { key: "connections", label: "Connexions" },
  { key: "runs", label: "Exécutions" },
  { key: "versions", label: "Versions" },
  { key: "webhooks", label: "Webhooks" },
  { key: "settings", label: "Réglages" },
];

const STATUS_META: Record<WorkflowStatus, { label: string; ink: "ok" | "ochre" | "idle" | "signal" }> = {
  draft: { label: "brouillon", ink: "idle" },
  active: { label: "actif", ink: "ok" },
  paused: { label: "en pause", ink: "ochre" },
  archived: { label: "archivé", ink: "idle" },
};

const TRIGGER_TYPES = new Set<string>(["trigger", "webhook", "schedule"]);

const TRIGGER_LABEL: Record<string, string> = {
  manual: "manuel",
  webhook: "webhook",
  schedule: "planification",
};

const FIELD_LABEL: CSSProperties = { display: "block", marginBottom: 5 };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "erreur inconnue";
}

/** The public URL of a webhook lives on the instance, never on the app origin:
 *  the desktop shell is loaded from tauri://localhost. */
function webhookUrlFor(token: string): string {
  return `${getServerUrl()}/api/webhook/${token}`;
}

function randomSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isWebhookTrigger(step: Step): boolean {
  return step.step_type === "webhook" || step.step_type === "trigger";
}

/** Blank means "not set"; anything non-numeric is reported as invalid. */
function optionalInt(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isInteger(value) ? value : "invalid";
}

/** The 2px rule on the left edge of a run row. */
function ruleInk(status: string): string {
  if (status === "cancelled") return "var(--rule-strong)";
  return `var(--${statusInk(status)})`;
}

function Tile({
  label,
  value,
  hint,
  size = 25,
  loading,
}: {
  label: string;
  value: string;
  hint?: string;
  size?: number;
  loading?: boolean;
}) {
  return (
    <div className="card" style={{ padding: "14px 16px 13px", minWidth: 0 }}>
      <span className="eyebrow">{label}</span>
      {loading ? (
        <div className="skeleton" style={{ height: size, width: 56, marginTop: 7 }} />
      ) : (
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: size,
            letterSpacing: "-0.03em",
            marginTop: 7,
            lineHeight: 1.15,
            color: "var(--paper)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {value}
        </div>
      )}
      {hint && <div style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

/** Blocks, not a spinner: the table's own grid, breathing. */
function TableSkeleton({ rows = 3, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div style={{ padding: "14px 14px", display: "grid", gap: 14 }}>
      {Array.from({ length: rows }).map((_, row) => (
        <div
          key={row}
          style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 16, alignItems: "center" }}
        >
          <div className="skeleton" style={{ height: 12, width: 64 }} />
          {Array.from({ length: cols - 1 }).map((__, col) => (
            <div key={col} className="skeleton" style={{ height: 11, width: col === 0 ? "66%" : "44%" }} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Notice({
  kind,
  text,
  onClose,
}: {
  kind: "ok" | "brick";
  text: string;
  onClose: () => void;
}) {
  return (
    <div
      role={kind === "brick" ? "alert" : "status"}
      style={{
        marginBottom: 12,
        padding: "9px 12px",
        borderRadius: "var(--r-sm)",
        border: "1px solid var(--rule-strong)",
        background: kind === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
        color: kind === "brick" ? "var(--brick)" : "var(--ok)",
        fontSize: 12.5,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
      }}
    >
      <span style={{ wordBreak: "break-word" }}>{text}</span>
      <button className="btn ghost sm" onClick={onClose} style={{ flexShrink: 0 }}>
        Fermer
      </button>
    </div>
  );
}

type MenuItem = {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  title?: string;
  danger?: boolean;
  checked?: boolean;
};

/**
 * The row's secondary actions, behind one glyph.
 *
 * The panel is portalled and positioned from the trigger's rectangle: a
 * dropdown inside `.card` (overflow: hidden) would be clipped by the table.
 */
function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || triggerRef.current?.contains(target))) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimated = items.length * 28 + 12;
    const below = window.innerHeight - rect.bottom;
    setPos({
      top: below >= estimated + 8 ? rect.bottom + 6 : Math.max(10, rect.top - estimated - 6),
      right: Math.max(10, window.innerWidth - rect.right),
    });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn ghost sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
        style={{
          width: 28,
          padding: 0,
          flexShrink: 0,
          fontSize: 14,
          lineHeight: 1,
          color: open ? "var(--paper)" : "var(--muted)",
        }}
      >
        …
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            className="card-raised anim-pop"
            style={{
              position: "fixed",
              top: pos.top,
              right: pos.right,
              zIndex: 80,
              minWidth: 212,
              padding: 4,
              boxShadow: "var(--shadow-pop)",
            }}
          >
            {items.map((item, index) => (
              <Fragment key={item.label}>
                {item.danger && index > 0 && <hr className="hairline" style={{ margin: "4px 2px" }} />}
                <button
                  type="button"
                  role="menuitem"
                  className="btn ghost sm"
                  disabled={item.disabled}
                  title={item.title}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  style={{
                    width: "100%",
                    padding: "0 9px",
                    justifyContent: "flex-start",
                    textAlign: "left",
                    fontSize: 12.5,
                    fontWeight: 450,
                    color: item.checked
                      ? "var(--signal)"
                      : item.danger
                        ? "var(--brick)"
                        : "var(--paper)",
                  }}
                >
                  {item.checked ? `✓ ${item.label}` : item.label}
                </button>
              </Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

function WorkflowSettings({
  workflow,
  saving,
  saveError,
  onSave,
}: {
  workflow: Workflow;
  saving: boolean;
  saveError: string | null;
  onSave: (payload: Partial<Workflow>) => void;
}) {
  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description ?? "");
  const [status, setStatus] = useState<Workflow["status"]>(workflow.status);
  const [tags, setTags] = useState((workflow.tags ?? []).join(", "));
  const [maxConcurrent, setMaxConcurrent] = useState(
    workflow.max_concurrent != null ? String(workflow.max_concurrent) : ""
  );
  const [failureUrl, setFailureUrl] = useState(workflow.failure_webhook_url ?? "");
  const [failureFormat, setFailureFormat] = useState<"generic" | "slack" | "discord">(
    workflow.failure_webhook_format ?? "generic"
  );
  const [thresholdCount, setThresholdCount] = useState(
    workflow.failure_threshold_count != null ? String(workflow.failure_threshold_count) : ""
  );
  const [thresholdMinutes, setThresholdMinutes] = useState(
    workflow.failure_threshold_minutes != null ? String(workflow.failure_threshold_minutes) : ""
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError(null);

    const trimmedName = name.trim();
    if (trimmedName === "") {
      setLocalError("Le nom est obligatoire.");
      return;
    }

    const maxConcurrentValue = optionalInt(maxConcurrent);
    if (maxConcurrentValue === "invalid") {
      setLocalError("La concurrence maximale doit être un entier (vide = illimitée).");
      return;
    }
    if (maxConcurrentValue !== null && (maxConcurrentValue < 1 || maxConcurrentValue > 100)) {
      setLocalError("La concurrence maximale va de 1 à 100.");
      return;
    }

    const url = failureUrl.trim();
    if (url !== "") {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("scheme");
      } catch {
        setLocalError("L'URL d'alerte doit commencer par http:// ou https://.");
        return;
      }
    }

    let countValue: number | null = null;
    let minutesValue: number | null = null;

    if (url !== "") {
      const parsedCount = optionalInt(thresholdCount);
      if (parsedCount === "invalid") {
        setLocalError("Le nombre d'échecs du seuil doit être un entier.");
        return;
      }
      if (parsedCount !== null && (parsedCount < 2 || parsedCount > 100)) {
        setLocalError("Le nombre d'échecs du seuil va de 2 à 100.");
        return;
      }
      countValue = parsedCount;

      if (parsedCount !== null) {
        const parsedMinutes = thresholdMinutes.trim() === "" ? 60 : optionalInt(thresholdMinutes);
        if (parsedMinutes === "invalid") {
          setLocalError("La fenêtre du seuil doit être un entier en minutes.");
          return;
        }
        if (parsedMinutes !== null && (parsedMinutes < 1 || parsedMinutes > 1440)) {
          setLocalError("La fenêtre du seuil va de 1 à 1440 minutes.");
          return;
        }
        minutesValue = parsedMinutes;
      }
    }

    const tagList = Array.from(
      new Set(
        tags
          .split(",")
          .map((tag) => tag.trim())
          .filter((tag) => tag !== "")
      )
    );

    onSave({
      name: trimmedName,
      description: description.trim() || null,
      status,
      tags: tagList.length > 0 ? tagList : null,
      max_concurrent: maxConcurrentValue,
      failure_webhook_url: url === "" ? null : url,
      failure_webhook_format: failureFormat,
      failure_threshold_count: countValue,
      failure_threshold_minutes: minutesValue,
      rev: workflow.rev,
    });
  };

  const error = localError ?? saveError;

  return (
    <form onSubmit={submit} style={{ padding: "16px 16px 14px" }}>
      <div className="eyebrow">Identité</div>

      <div style={{ marginTop: 10 }}>
        <label className="eyebrow" htmlFor="settings-name" style={FIELD_LABEL}>
          Nom
        </label>
        <input
          id="settings-name"
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
      </div>

      <div style={{ marginTop: 12 }}>
        <label className="eyebrow" htmlFor="settings-description" style={FIELD_LABEL}>
          Description
        </label>
        <textarea
          id="settings-description"
          className="input"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Ce que fait ce workflow, en une phrase."
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.4fr", gap: 12, marginTop: 12 }}>
        <div>
          <label className="eyebrow" htmlFor="settings-status" style={FIELD_LABEL}>
            Statut
          </label>
          <select
            id="settings-status"
            className="input"
            value={status}
            onChange={(event) => setStatus(event.target.value as Workflow["status"])}
          >
            <option value="draft">Brouillon</option>
            <option value="active">Actif</option>
            <option value="paused">En pause</option>
            <option value="archived">Archivé</option>
          </select>
        </div>
        <div>
          <label className="eyebrow" htmlFor="settings-concurrency" style={FIELD_LABEL}>
            Concurrence max.
          </label>
          <input
            id="settings-concurrency"
            className="input"
            type="number"
            min={1}
            max={100}
            placeholder="illimitée"
            value={maxConcurrent}
            onChange={(event) => setMaxConcurrent(event.target.value)}
          />
        </div>
        <div>
          <label className="eyebrow" htmlFor="settings-tags" style={FIELD_LABEL}>
            Tags (séparés par des virgules)
          </label>
          <input
            id="settings-tags"
            className="input"
            placeholder="facturation, quotidien"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
          />
        </div>
      </div>

      <hr className="hairline" style={{ margin: "18px 0 14px" }} />

      <div className="eyebrow">Alertes d&apos;échec</div>

      <div style={{ marginTop: 10 }}>
        <label className="eyebrow" htmlFor="settings-failure-url" style={FIELD_LABEL}>
          Webhook d&apos;alerte (URL)
        </label>
        <input
          id="settings-failure-url"
          className="input"
          placeholder="https://hooks.slack.com/services/…"
          value={failureUrl}
          onChange={(event) => setFailureUrl(event.target.value)}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 12, marginTop: 12 }}>
        <div>
          <label className="eyebrow" htmlFor="settings-failure-format" style={FIELD_LABEL}>
            Format
          </label>
          <select
            id="settings-failure-format"
            className="input"
            value={failureFormat}
            onChange={(event) => setFailureFormat(event.target.value as "generic" | "slack" | "discord")}
          >
            <option value="generic">Générique (JSON)</option>
            <option value="slack">Slack — {"{ text }"}</option>
            <option value="discord">Discord — {"{ content }"}</option>
          </select>
        </div>
        <div>
          <label className="eyebrow" htmlFor="settings-threshold-count" style={FIELD_LABEL}>
            Seuil — échecs
          </label>
          <input
            id="settings-threshold-count"
            className="input"
            type="number"
            min={2}
            max={100}
            placeholder="—"
            value={thresholdCount}
            onChange={(event) => setThresholdCount(event.target.value)}
          />
        </div>
        <div>
          <label className="eyebrow" htmlFor="settings-threshold-minutes" style={FIELD_LABEL}>
            Fenêtre (min)
          </label>
          <input
            id="settings-threshold-minutes"
            className="input"
            type="number"
            min={1}
            max={1440}
            placeholder="60"
            value={thresholdMinutes}
            onChange={(event) => setThresholdMinutes(event.target.value)}
          />
        </div>
      </div>

      <div style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 8, lineHeight: 1.55 }}>
        Un webhook annonce chaque run échoué. Le seuil (N échecs en M minutes) ajoute un seul événement
        <span className="mono"> workflow.failure_threshold</span> par fenêtre. Vider l&apos;URL retire le
        canal et le seuil.
      </div>

      {error && (
        <div style={{ marginTop: 12 }}>
          <ErrorCard message={error} />
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        <button type="submit" className="btn" disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer les réglages"}
        </button>
      </div>
    </form>
  );
}

function stepName(step: Step): string {
  return step.label && step.label.trim() !== "" ? step.label : step.step_type;
}

function stepLabelOf(id: number, steps: Step[]): string {
  const found = steps.find((step) => step.id === id);
  if (!found) return `#${id}`;
  return `${stepName(found)} (${found.step_type})`;
}

function isFieldChange(value: unknown): value is WorkflowDiffFieldChange {
  return typeof value === "object" && value !== null && "from" in value && "to" in value;
}

function showValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value === "" ? "(vide)" : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** A `changed` step carries `label`/`step_type` as {from,to} and `config` as a
 *  nested map of the same; any other shape is rendered as a JSON blob. */
function StepFields({ change }: { change: WorkflowDiffStepChange }) {
  const rows: { key: string; from: unknown; to: unknown }[] = [];
  const extra: { key: string; value: unknown }[] = [];

  for (const [key, value] of Object.entries(change.fields)) {
    if (key === "config" && typeof value === "object" && value !== null) {
      // `config` is a nested map of config key -> change, even when a config
      // key happens to be named `from` or `to`.
      for (const [sub, inner] of Object.entries(value as Record<string, WorkflowDiffFieldChange>)) {
        rows.push({ key: `config.${sub}`, from: inner?.from, to: inner?.to });
      }
    } else if (isFieldChange(value)) {
      rows.push({ key, from: value.from, to: value.to });
    } else if (typeof value === "object" && value !== null) {
      for (const [sub, inner] of Object.entries(value as Record<string, WorkflowDiffFieldChange>)) {
        rows.push({ key: `${key}.${sub}`, from: inner?.from, to: inner?.to });
      }
    } else {
      extra.push({ key, value });
    }
  }

  return (
    <div style={{ borderTop: "1px solid var(--rule)", marginTop: 6, paddingTop: 6 }}>
      {rows.map((row) => (
        <div key={row.key} style={{ display: "flex", gap: 8, fontSize: 11, padding: "3px 0" }}>
          <span className="mono" style={{ color: "var(--faint)", minWidth: 150, flexShrink: 0 }}>
            {row.key}
          </span>
          <span className="mono" style={{ color: "var(--brick)", wordBreak: "break-all" }}>
            {showValue(row.from)}
          </span>
          <span style={{ color: "var(--faint)" }}>→</span>
          <span className="mono" style={{ color: "var(--ok)", wordBreak: "break-all" }}>
            {showValue(row.to)}
          </span>
        </div>
      ))}
      {extra.map((row) => (
        <div key={row.key} className="mono" style={{ fontSize: 11, color: "var(--muted)", padding: "3px 0" }}>
          {row.key} : {JSON.stringify(row.value)}
        </div>
      ))}
    </div>
  );
}

function DiffView({ diff, steps }: { diff: WorkflowVersionDiff; steps: Step[] }) {
  const { summary } = diff;
  const total =
    summary.steps_added +
    summary.steps_removed +
    summary.steps_changed +
    summary.connections_added +
    summary.connections_removed;

  return (
    <div className="card" style={{ padding: "12px 14px", marginTop: 10 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <GitCompare size={11} />
            Diff {diff.from.version_number} → {diff.to.version_number}
          </div>
          <div style={{ color: "var(--muted)", fontSize: 11.5, marginTop: 3 }}>
            {fmtDate(diff.from.created_at)} → {fmtDate(diff.to.created_at)}
          </div>
        </div>
        <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--faint)" }}>
          {summary.steps_added} + · {summary.steps_removed} − · {summary.steps_changed} ~ ·{" "}
          {summary.connections_added} liens+ · {summary.connections_removed} liens−
        </span>
      </div>

      {total === 0 && <Empty>Aucune différence entre ces deux définitions.</Empty>}

      {diff.steps.added.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="eyebrow" style={{ color: "var(--ok)" }}>
            Étapes ajoutées
          </div>
          {diff.steps.added.map((step) => (
            <div key={step.id} className="mono" style={{ fontSize: 11, padding: "2px 0" }}>
              + {step.label ?? "—"}{" "}
              <span style={{ color: "var(--faint)" }}>
                {step.step_type ?? ""} #{step.id}
              </span>
            </div>
          ))}
        </div>
      )}

      {diff.steps.removed.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="eyebrow" style={{ color: "var(--brick)" }}>
            Étapes supprimées
          </div>
          {diff.steps.removed.map((step) => (
            <div key={step.id} className="mono" style={{ fontSize: 11, padding: "2px 0" }}>
              − {step.label ?? "—"}{" "}
              <span style={{ color: "var(--faint)" }}>
                {step.step_type ?? ""} #{step.id}
              </span>
            </div>
          ))}
        </div>
      )}

      {diff.steps.changed.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="eyebrow" style={{ color: "var(--ochre)" }}>
            Étapes modifiées
          </div>
          {diff.steps.changed.map((change) => (
            <div key={change.id} style={{ marginTop: 6 }}>
              <div style={{ fontSize: 12 }}>
                {change.label ?? `#${change.id}`}{" "}
                <span className="mono" style={{ color: "var(--faint)", fontSize: 10 }}>
                  #{change.id}
                </span>
              </div>
              <StepFields change={change} />
            </div>
          ))}
        </div>
      )}

      {(diff.connections.added.length > 0 || diff.connections.removed.length > 0) && (
        <div style={{ marginTop: 12 }}>
          <div className="eyebrow">Liens</div>
          {diff.connections.added.map((connection, index) => (
            <div
              key={`a-${connection.from_step_id}-${connection.to_step_id}-${index}`}
              className="mono"
              style={{ fontSize: 11, color: "var(--ok)", padding: "2px 0" }}
            >
              + {stepLabelOf(connection.from_step_id, steps)} → {stepLabelOf(connection.to_step_id, steps)}
            </div>
          ))}
          {diff.connections.removed.map((connection, index) => (
            <div
              key={`r-${connection.from_step_id}-${connection.to_step_id}-${index}`}
              className="mono"
              style={{ fontSize: 11, color: "var(--brick)", padding: "2px 0" }}
            >
              − {stepLabelOf(connection.from_step_id, steps)} → {stepLabelOf(connection.to_step_id, steps)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 12,
          marginBottom: 8,
        }}
      >
        <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{title}</h2>
        {actions}
      </div>
      {children}
    </div>
  );
}

export default function WorkflowDetail() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const workflowId = Number(params.id);
  const validId = Number.isFinite(workflowId) && workflowId > 0;
  const isAdmin = getUser()?.role === "admin";
  const compareRef = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<Tab>("steps");
  const [notice, setNotice] = useState<{ kind: "ok" | "brick"; text: string } | null>(null);
  const [diffFrom, setDiffFrom] = useState<number | null>(null);
  const [diffTo, setDiffTo] = useState<number | null>(null);
  const [webhookStepId, setWebhookStepId] = useState<number | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<{ id: number; value: string } | null>(null);

  const workflowQuery = useQuery({
    queryKey: ["workflow", workflowId],
    queryFn: () => workflowsApi.get(workflowId),
    enabled: validId,
  });

  const stepsQuery = useQuery({
    queryKey: ["steps", workflowId],
    queryFn: () => stepsApi.list(workflowId),
    enabled: validId,
  });

  const connectionsQuery = useQuery({
    queryKey: ["connections", workflowId],
    queryFn: () => connectionsApi.list(workflowId),
    enabled: validId,
  });

  const executionsQuery = useQuery({
    queryKey: ["workflow-executions", workflowId],
    queryFn: () => executionsApi.list(workflowId),
    enabled: validId && tab === "runs",
    refetchInterval: tab === "runs" ? 10_000 : false,
  });

  const versionsQuery = useQuery({
    queryKey: ["workflow-versions", workflowId],
    queryFn: () => workflowsApi.versions(workflowId),
    enabled: validId && tab === "versions",
  });

  const webhooksQuery = useQuery({
    queryKey: ["workflow-webhooks", workflowId],
    queryFn: () => webhooksApi.list(workflowId),
    enabled: validId && tab === "webhooks",
  });

  const diffQuery = useQuery({
    queryKey: ["workflow-diff", workflowId, diffFrom, diffTo],
    queryFn: () => workflowsApi.versionDiff(workflowId, diffFrom as number, diffTo as number),
    enabled: validId && diffFrom !== null && diffTo !== null && diffFrom !== diffTo,
  });

  const deployMutation = useMutation({
    mutationFn: () => workflowsApi.deploy(workflowId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflow", workflowId] });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      void qc.invalidateQueries({ queryKey: ["workflow-versions", workflowId] });
      setNotice({ kind: "ok", text: "Workflow déployé : une version est épinglée." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Déploiement impossible : ${errorMessage(err)}` }),
  });

  const executeMutation = useMutation({
    mutationFn: () => workflowsApi.execute(workflowId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["runs"] });
      void qc.invalidateQueries({ queryKey: ["workflow-executions", workflowId] });
      navigate(`/runs/${res.data.id}`);
    },
    onError: (err) => setNotice({ kind: "brick", text: `Lancement impossible : ${errorMessage(err)}` }),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: Partial<Workflow>) => workflowsApi.update(workflowId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflow", workflowId] });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      setNotice({ kind: "ok", text: "Réglages enregistrés." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Enregistrement impossible : ${errorMessage(err)}` }),
  });

  const restoreMutation = useMutation({
    mutationFn: (versionId: number) => workflowsApi.restoreVersion(workflowId, versionId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflow", workflowId] });
      void qc.invalidateQueries({ queryKey: ["steps", workflowId] });
      void qc.invalidateQueries({ queryKey: ["connections", workflowId] });
      void qc.invalidateQueries({ queryKey: ["workflow-versions", workflowId] });
      setNotice({
        kind: "ok",
        text: `Version ${res.data.restored_from} restaurée : ${res.data.steps} étape(s), ${res.data.connections} lien(s), nouvelle version ${res.data.version}.`,
      });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Restauration impossible : ${errorMessage(err)}` }),
  });

  const deleteConnectionMutation = useMutation({
    mutationFn: (connectionId: number) => connectionsApi.remove(workflowId, connectionId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["connections", workflowId] });
      void qc.invalidateQueries({ queryKey: ["workflow", workflowId] });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Suppression impossible : ${errorMessage(err)}` }),
  });

  const createWebhookMutation = useMutation({
    mutationFn: (stepId: number) => webhooksApi.create(workflowId, stepId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      setWebhookStepId(null);
      setNotice({ kind: "ok", text: "Webhook créé : POSTez sur l'URL pour démarrer un run." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Création du webhook impossible : ${errorMessage(err)}` }),
  });

  const toggleWebhookMutation = useMutation({
    mutationFn: (id: number) => webhooksApi.toggle(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      setNotice({ kind: "ok", text: res.data.is_active ? "Webhook activé." : "Webhook désactivé." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Mise à jour impossible : ${errorMessage(err)}` }),
  });

  const regenerateWebhookMutation = useMutation({
    mutationFn: (id: number) => webhooksApi.regenerate(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      if (res.data.secret) setRevealedSecret({ id: res.data.id, value: res.data.secret });
      setNotice({
        kind: "ok",
        text: "URL et secret régénérés : la signature est désormais requise. Copiez le secret, il ne sera plus affiché ensuite.",
      });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Régénération impossible : ${errorMessage(err)}` }),
  });

  const deleteWebhookMutation = useMutation({
    mutationFn: (id: number) => webhooksApi.delete(id),
    onSuccess: (_res, id) => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      setRevealedSecret((current) => (current?.id === id ? null : current));
      setNotice({ kind: "ok", text: "Webhook supprimé." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Suppression impossible : ${errorMessage(err)}` }),
  });

  const secretMutation = useMutation({
    mutationFn: ({ id, secret }: { id: number; secret: string | null }) => webhooksApi.setSecret(id, secret),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      if (res.data.secret) {
        setRevealedSecret({ id: res.data.id, value: res.data.secret });
        setNotice({ kind: "ok", text: "Signature activée : chaque appel doit porter l'en-tête HMAC." });
      } else {
        setRevealedSecret((current) => (current?.id === res.data.id ? null : current));
        setNotice({ kind: "ok", text: "Signature retirée : l'URL seule suffit à démarrer un run." });
      }
    },
    onError: (err) => setNotice({ kind: "brick", text: `Signature impossible : ${errorMessage(err)}` }),
  });

  // Pick the first trigger step that has no webhook yet once the tab opens.
  useEffect(() => {
    if (tab !== "webhooks" || !stepsQuery.data || !webhooksQuery.data || webhooksQuery.isFetching) return;
    const available = stepsQuery.data.data.filter(
      (step) =>
        isWebhookTrigger(step) &&
        !webhooksQuery.data.data.some((webhook) => webhook.step_id === step.id)
    );
    if (webhookStepId === null || !available.some((step) => step.id === webhookStepId)) {
      setWebhookStepId(available.length > 0 ? available[0].id : null);
    }
  }, [tab, webhookStepId, stepsQuery.data, webhooksQuery.data, webhooksQuery.isFetching]);

  if (!validId) {
    return (
      <div>
        <PageHeader eyebrow="02 — atelier" title="Workflow" />
        <ErrorCard message="Identifiant de workflow invalide." />
      </div>
    );
  }

  const workflow = workflowQuery.data?.data;
  const steps = stepsQuery.data?.data ?? [];
  const connections = connectionsQuery.data?.data ?? [];
  const versions = versionsQuery.data?.data ?? [];
  const webhooks = webhooksQuery.data?.data ?? [];
  const runs: Execution[] = executionsQuery.data?.data ?? [];

  const copy = (text: string, what: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setNotice({ kind: "ok", text: `${what} copié.` }))
      .catch(() => setNotice({ kind: "brick", text: "Copie impossible : clipboard refusé." }));
  };

  const webhookTriggerSteps = steps.filter(isWebhookTrigger);
  const availableWebhookSteps = webhookTriggerSteps.filter(
    (step) => !webhooks.some((webhook) => webhook.step_id === step.id)
  );
  const targetWebhookStep = availableWebhookSteps.find((step) => step.id === webhookStepId) ?? null;

  const firstWebhook = webhooks[0] ?? null;
  const curlCommand = firstWebhook
    ? `curl -X POST ${webhookUrlFor(firstWebhook.token)} -H "Content-Type: application/json" -d '{"text": "bonjour"}'`
    : "";

  const runDiff = (from: number, to: number) => {
    if (from === to) {
      setNotice({ kind: "brick", text: "Choisissez deux versions différentes à comparer." });
      return;
    }
    setDiffFrom(from);
    setDiffTo(to);
  };

  const pickDiff = (versionId: number, side: "from" | "to") => {
    if (side === "from") setDiffFrom(versionId);
    else setDiffTo(versionId);
    compareRef.current?.scrollIntoView({ block: "nearest" });
  };

  const versionSelectValue = (value: number | null): string => (value === null ? "" : String(value));

  const restoringId = restoreMutation.isPending ? restoreMutation.variables : undefined;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <Link to="/workflows" className="btn ghost sm" title="Retour à la liste des workflows">
          <ArrowLeft size={12} /> Workflows
        </Link>
        <span className="eyebrow">02 — atelier</span>
      </div>

      {workflowQuery.isError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={`Workflow illisible : ${errorMessage(workflowQuery.error)}`} />
          <button className="btn sm" style={{ marginTop: 10 }} onClick={() => void workflowQuery.refetch()}>
            Réessayer
          </button>
        </div>
      )}

      {workflowQuery.isLoading && (
        <div style={{ marginBottom: 20 }}>
          <div className="skeleton" style={{ height: 10, width: 120 }} />
          <div className="skeleton" style={{ height: 28, width: 300, marginTop: 10 }} />
          <div className="skeleton" style={{ height: 12, width: 230, marginTop: 12 }} />
        </div>
      )}

      {workflow && (
        <PageHeader
          eyebrow={`workflow #${workflow.id}`}
          title={workflow.name}
          actions={
            <>
              {isAdmin && (
                <button
                  className="btn primary"
                  disabled={deployMutation.isPending}
                  onClick={() => deployMutation.mutate()}
                  title="Déployer : épingle la définition et active le workflow"
                >
                  <Rocket size={12} /> {deployMutation.isPending ? "Déploiement…" : "Déployer"}
                </button>
              )}
              <button
                className={isAdmin ? "btn" : "btn primary"}
                disabled={executeMutation.isPending || stepsQuery.isLoading || steps.length === 0}
                onClick={() => executeMutation.mutate()}
                title={
                  stepsQuery.isLoading
                    ? "Chargement des étapes…"
                    : steps.length === 0
                      ? "Ajoutez une étape avant de lancer"
                      : "Lancer une exécution manuelle"
                }
              >
                {executeMutation.isPending ? "Lancement…" : "Lancer"}
              </button>
              <Link
                className="btn"
                to={`/workflows/${workflow.id}/build`}
                title="Éditer le graphe dans le builder"
              >
                Builder
              </Link>
              <button
                className="btn ghost"
                onClick={() => void workflowQuery.refetch()}
                disabled={workflowQuery.isFetching}
                title="Rafraîchir"
                aria-label="Rafraîchir"
              >
                <RefreshCw size={12} />
              </button>
            </>
          }
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className={`pill ${STATUS_META[workflow.status].ink}`}>
              {STATUS_META[workflow.status].label}
            </span>
            <span title={fmtDate(workflow.updated_at)}>Mis à jour {fmtRelative(workflow.updated_at)}</span>
            {workflow.description && <span>· {workflow.description}</span>}
          </div>
        </PageHeader>
      )}

      {notice && <Notice kind={notice.kind} text={notice.text} onClose={() => setNotice(null)} />}

      {workflow && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
              gap: 12,
              marginBottom: 18,
            }}
          >
            <Tile
              label="Étapes"
              value={stepsQuery.isLoading ? "" : String(steps.length)}
              hint="dans le graphe"
              loading={stepsQuery.isLoading}
            />
            <Tile
              label="Connexions"
              value={connectionsQuery.isLoading ? "" : String(connections.length)}
              hint="liens entre étapes"
              loading={connectionsQuery.isLoading}
            />
            <Tile
              label="Concurrence max"
              value={workflow.max_concurrent != null ? String(workflow.max_concurrent) : "—"}
              hint={workflow.max_concurrent != null ? "runs simultanés" : "sans limite"}
            />
            <Tile
              label="Dernière mise à jour"
              value={fmtRelative(workflow.updated_at)}
              hint={fmtDate(workflow.updated_at)}
              size={17}
            />
          </div>

          <div
            role="tablist"
            aria-label="Sections du workflow"
            style={{
              display: "flex",
              gap: 2,
              flexWrap: "wrap",
              borderBottom: "1px solid var(--rule)",
              marginBottom: 16,
            }}
          >
            {TABS.map((entry) => {
              const active = tab === entry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(entry.key)}
                  style={{
                    background: "none",
                    border: 0,
                    borderBottom: active ? "2px solid var(--signal)" : "2px solid transparent",
                    marginBottom: -1,
                    padding: "8px 12px",
                    cursor: "pointer",
                    fontFamily: "var(--mono)",
                    fontSize: 10.5,
                    letterSpacing: "0.12em",
                    textTransform: "uppercase",
                    color: active ? "var(--paper)" : "var(--muted)",
                    transition: "color var(--fast) var(--ease), border-color var(--fast) var(--ease)",
                  }}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>

          {tab === "steps" && (
            <Section
              title="Étapes"
              actions={
                <Link className="btn sm" to={`/workflows/${workflow.id}/build`}>
                  Ouvrir le builder
                </Link>
              }
            >
              <div className="card">
                {stepsQuery.isError && (
                  <div style={{ padding: 12 }}>
                    <ErrorCard message={`Étapes illisibles : ${errorMessage(stepsQuery.error)}`} />
                  </div>
                )}
                {stepsQuery.isLoading && <TableSkeleton rows={3} cols={4} />}
                {stepsQuery.data && steps.length === 0 && (
                  <Empty>
                    Ce workflow n&apos;a aucune étape.{" "}
                    <Link to={`/workflows/${workflow.id}/build`}>Ouvrez le builder pour en ajouter.</Link>
                  </Empty>
                )}
                {steps.length > 0 && (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Libellé</th>
                        <th>Type</th>
                        <th>Config</th>
                      </tr>
                    </thead>
                    <tbody>
                      {steps.map((step) => (
                        <tr key={step.id}>
                          <td className="mono" style={{ color: "var(--faint)" }}>
                            {step.id}
                          </td>
                          <td>
                            <strong style={{ fontWeight: 600 }}>{stepName(step)}</strong>
                          </td>
                          <td>
                            <span className={`pill ${TRIGGER_TYPES.has(step.step_type) ? "signal" : "idle"}`}>
                              {step.step_type}
                            </span>
                          </td>
                          <td style={{ maxWidth: 380 }}>
                            <code className="mono" style={{ color: "var(--faint)", fontSize: 11, wordBreak: "break-all" }}>
                              {JSON.stringify(step.config ?? {}).slice(0, 140)}
                            </code>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </Section>
          )}

          {tab === "connections" && (
            <Section title="Connexions">
              <div className="card">
                {connectionsQuery.isError && (
                  <div style={{ padding: 12 }}>
                    <ErrorCard message={`Connexions illisibles : ${errorMessage(connectionsQuery.error)}`} />
                  </div>
                )}
                {connectionsQuery.isLoading && <TableSkeleton rows={3} cols={4} />}
                {connectionsQuery.data && connections.length === 0 && (
                  <Empty>Aucune connexion entre les étapes.</Empty>
                )}
                {connections.length > 0 && (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th />
                        <th>Cible</th>
                        <th>Type</th>
                        <th style={{ textAlign: "right" }} />
                      </tr>
                    </thead>
                    <tbody>
                      {connections.map((connection: StepConnection) => (
                        <tr key={connection.id}>
                          <td>{stepLabelOf(connection.source_step_id, steps)}</td>
                          <td className="mono" style={{ color: "var(--faint)" }}>
                            →
                          </td>
                          <td>{stepLabelOf(connection.target_step_id, steps)}</td>
                          <td>
                            <span className={`pill ${connection.type === "error" ? "brick" : "ok"}`}>
                              {connection.type}
                            </span>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="btn ghost sm"
                              disabled={deleteConnectionMutation.isPending}
                              onClick={() => {
                                if (window.confirm("Supprimer cette connexion ?")) {
                                  deleteConnectionMutation.mutate(connection.id);
                                }
                              }}
                              title="Supprimer la connexion"
                              aria-label="Supprimer la connexion"
                              style={{ color: "var(--faint)", padding: "0 7px" }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </Section>
          )}

          {tab === "runs" && (
            <Section
              title="Exécutions"
              actions={
                <Link to="/runs" style={{ fontSize: 12 }}>
                  toutes les exécutions →
                </Link>
              }
            >
              <div className="card">
                {executionsQuery.isError && (
                  <div style={{ padding: 12 }}>
                    <ErrorCard message={`Exécutions illisibles : ${errorMessage(executionsQuery.error)}`} />
                  </div>
                )}
                {executionsQuery.isLoading && <TableSkeleton rows={3} cols={5} />}
                {executionsQuery.data && runs.length === 0 && (
                  <Empty>Aucune exécution pour ce workflow.</Empty>
                )}
                {runs.length > 0 && (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Statut</th>
                        <th>Déclencheur</th>
                        <th>Durée</th>
                        <th>Quand</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => (
                        <tr key={run.id}>
                          <td
                            className="mono"
                            style={{ borderLeft: `2px solid ${ruleInk(run.status)}` }}
                          >
                            <Link to={`/runs/${run.id}`}>{run.id}</Link>
                          </td>
                          <td>
                            <StatusPill status={run.status} />
                          </td>
                          <td style={{ color: "var(--muted)" }}>
                            {TRIGGER_LABEL[run.triggered_by] ?? run.triggered_by}
                          </td>
                          <td className="mono">{fmtDuration(run.duration_ms)}</td>
                          <td style={{ color: "var(--faint)" }} title={fmtDate(run.created_at)}>
                            {fmtRelative(run.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </Section>
          )}

          {tab === "versions" && (
            <>
              <Section
                title="Historique de versions"
                actions={
                  <button
                    className="btn ghost sm"
                    onClick={() => void versionsQuery.refetch()}
                    disabled={versionsQuery.isFetching}
                    title="Rafraîchir l'historique"
                  >
                    <RefreshCw size={11} /> Rafraîchir
                  </button>
                }
              >
                <div className="card">
                  {versionsQuery.isError && (
                    <div style={{ padding: 12 }}>
                      <ErrorCard message={`Versions illisibles : ${errorMessage(versionsQuery.error)}`} />
                    </div>
                  )}
                  {versionsQuery.isLoading && <TableSkeleton rows={3} cols={5} />}
                  {versionsQuery.data && versions.length === 0 && (
                    <Empty>
                      Aucune version épinglée. Déployer le workflow en épingle une première.
                    </Empty>
                  )}
                  {versions.length > 0 && (
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Version</th>
                          <th>Épinglée</th>
                          <th>Étapes</th>
                          <th>Liens</th>
                          <th>Exécutions</th>
                          <th style={{ textAlign: "right" }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {versions.map((version: WorkflowVersionRow) => (
                          <tr key={version.id}>
                            <td className="mono" style={{ whiteSpace: "nowrap" }}>
                              v{version.version_number}
                              {version.is_current && (
                                <span className="pill ok" style={{ marginLeft: 8 }}>
                                  courante
                                </span>
                              )}
                            </td>
                            <td style={{ color: "var(--faint)" }} title={fmtDate(version.created_at)}>
                              {fmtRelative(version.created_at)}
                            </td>
                            <td className="mono">{version.steps}</td>
                            <td className="mono">{version.connections}</td>
                            <td className="mono">{version.executions_count}</td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <div
                                style={{
                                  display: "flex",
                                  gap: 4,
                                  justifyContent: "flex-end",
                                  alignItems: "center",
                                }}
                              >
                                <button
                                  className="btn sm"
                                  disabled={!isAdmin || restoreMutation.isPending || version.is_current}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Restaurer la version ${version.version_number} ? Le graphe courant sera remplacé et une nouvelle version sera épinglée.`
                                      )
                                    ) {
                                      restoreMutation.mutate(version.id);
                                    }
                                  }}
                                  title={
                                    !isAdmin
                                      ? "Réservé aux administrateurs"
                                      : version.is_current
                                        ? "Le graphe courant correspond déjà à cette version"
                                        : "Restaurer cette version comme nouvelle version"
                                  }
                                >
                                  {restoringId === version.id ? "…" : "Restaurer"}
                                </button>
                                <RowMenu
                                  label={`Plus d'actions pour la version ${version.version_number}`}
                                  items={[
                                    {
                                      label: "Diff : départ",
                                      onSelect: () => pickDiff(version.id, "from"),
                                      checked: diffFrom === version.id,
                                      title: "Choisir comme version de départ du diff",
                                    },
                                    {
                                      label: "Diff : arrivée",
                                      onSelect: () => pickDiff(version.id, "to"),
                                      checked: diffTo === version.id,
                                      title: "Choisir comme version d'arrivée du diff",
                                    },
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Section>

              <div ref={compareRef}>
                <Section title="Comparer deux versions">
                  <div
                    className="card"
                    style={{
                      padding: "10px 12px",
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <label className="eyebrow" htmlFor="diff-from">
                      De
                    </label>
                    <select
                      id="diff-from"
                      className="input"
                      style={{ width: 132 }}
                      value={versionSelectValue(diffFrom)}
                      onChange={(event) =>
                        setDiffFrom(event.target.value === "" ? null : Number(event.target.value))
                      }
                    >
                      <option value="">—</option>
                      {versions.map((version) => (
                        <option key={version.id} value={version.id}>
                          v{version.version_number}
                        </option>
                      ))}
                    </select>
                    <label className="eyebrow" htmlFor="diff-to">
                      à
                    </label>
                    <select
                      id="diff-to"
                      className="input"
                      style={{ width: 132 }}
                      value={versionSelectValue(diffTo)}
                      onChange={(event) =>
                        setDiffTo(event.target.value === "" ? null : Number(event.target.value))
                      }
                    >
                      <option value="">—</option>
                      {versions.map((version) => (
                        <option key={version.id} value={version.id}>
                          v{version.version_number}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn"
                      disabled={diffFrom === null || diffTo === null || diffFrom === diffTo}
                      onClick={() => {
                        if (diffFrom !== null && diffTo !== null) runDiff(diffFrom, diffTo);
                      }}
                    >
                      <GitCompare size={12} /> Comparer
                    </button>
                  </div>

                  {diffQuery.isError && (
                    <div style={{ marginTop: 10 }}>
                      <ErrorCard message={`Diff impossible : ${errorMessage(diffQuery.error)}`} />
                    </div>
                  )}
                  {diffQuery.isFetching && (
                    <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="spinner" />
                      <span style={{ color: "var(--faint)", fontSize: 12 }}>Calcul du diff…</span>
                    </div>
                  )}
                  {diffQuery.data &&
                    diffFrom !== null &&
                    diffTo !== null &&
                    diffFrom !== diffTo && <DiffView diff={diffQuery.data.data} steps={steps} />}
                </Section>
              </div>
            </>
          )}

          {tab === "webhooks" && (
            <>
              <Section title="Webhooks">
                <div className="card" style={{ padding: "12px 14px", marginBottom: 12 }}>
                  <div style={{ color: "var(--muted)", fontSize: 12.5 }}>
                    Un webhook entrant démarre un run à chaque POST sur son URL. Le corps JSON devient
                    l&apos;entrée de la première étape.
                  </div>
                  <div style={{ marginTop: 10 }}>
                    {webhookTriggerSteps.length === 0 ? (
                      <div style={{ color: "var(--muted)", fontSize: 12.5 }}>
                        Aucune étape de type <span className="mono">webhook</span> dans ce workflow.
                        Ajoutez-en une dans le <Link to={`/workflows/${workflowId}/build`}>builder</Link>{" "}
                        pour obtenir une URL d&apos;entrée.
                      </div>
                    ) : availableWebhookSteps.length === 0 ? (
                      <div style={{ color: "var(--muted)", fontSize: 12.5 }}>
                        Toutes les étapes de type trigger ont déjà un webhook.
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <label className="eyebrow" htmlFor="webhook-step">
                          Étape trigger
                        </label>
                        <select
                          id="webhook-step"
                          className="input"
                          style={{ width: 240 }}
                          value={targetWebhookStep === null ? "" : String(targetWebhookStep.id)}
                          onChange={(event) =>
                            setWebhookStepId(event.target.value === "" ? null : Number(event.target.value))
                          }
                        >
                          <option value="">— choisir —</option>
                          {availableWebhookSteps.map((step) => (
                            <option key={step.id} value={step.id}>
                              #{step.id} · {stepName(step)}
                            </option>
                          ))}
                        </select>
                        <button
                          className="btn"
                          disabled={
                            createWebhookMutation.isPending ||
                            webhooksQuery.isFetching ||
                            targetWebhookStep === null
                          }
                          onClick={() => {
                            if (targetWebhookStep !== null) createWebhookMutation.mutate(targetWebhookStep.id);
                          }}
                          title="Créer un webhook pour cette étape"
                        >
                          Créer le webhook
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="card">
                  {webhooksQuery.isError && (
                    <div style={{ padding: 12 }}>
                      <ErrorCard message={`Webhooks illisibles : ${errorMessage(webhooksQuery.error)}`} />
                    </div>
                  )}
                  {webhooksQuery.isLoading && (
                    <div>
                      {[0, 1].map((row) => (
                        <div
                          key={row}
                          style={{
                            padding: "12px 14px",
                            borderBottom: row === 0 ? "1px solid var(--rule)" : undefined,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                            <div
                              className="skeleton"
                              style={{ height: 18, width: 190, borderRadius: "var(--r-pill)" }}
                            />
                            <div className="skeleton" style={{ height: 26, width: 120 }} />
                          </div>
                          <div className="skeleton" style={{ height: 26, marginTop: 10 }} />
                        </div>
                      ))}
                    </div>
                  )}
                  {webhooksQuery.data && webhooks.length === 0 && (
                    <Empty>Aucun webhook pour ce workflow.</Empty>
                  )}
                  {webhooks.map((webhook, index) => {
                    const url = webhookUrlFor(webhook.token);
                    const step = steps.find((candidate) => candidate.id === webhook.step_id);
                    const secretHere = revealedSecret?.id === webhook.id ? revealedSecret.value : null;
                    return (
                      <div
                        key={webhook.id}
                        style={{
                          padding: "12px 14px",
                          borderBottom: index < webhooks.length - 1 ? "1px solid var(--rule)" : undefined,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 10,
                            alignItems: "center",
                            flexWrap: "wrap",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span className={`pill ${webhook.is_active ? "ok" : "idle"}`}>
                              {webhook.is_active ? "actif" : "inactif"}
                            </span>
                            <span className={`pill ${webhook.signature_enabled ? "signal" : "idle"}`}>
                              {webhook.signature_enabled ? "signature HMAC" : "sans signature"}
                            </span>
                            <span style={{ color: "var(--muted)", fontSize: 12 }}>
                              {step ? stepName(step) : `étape #${webhook.step_id}`}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                            <button
                              className="btn sm"
                              onClick={() => copy(url, "URL du webhook")}
                              title="Copier l'URL"
                            >
                              <Copy size={11} /> Copier l&apos;URL
                            </button>
                            <RowMenu
                              label="Plus d'actions pour ce webhook"
                              items={[
                                {
                                  label: webhook.is_active ? "Désactiver" : "Activer",
                                  onSelect: () => toggleWebhookMutation.mutate(webhook.id),
                                  disabled: !isAdmin || toggleWebhookMutation.isPending,
                                  title: isAdmin
                                    ? "Activer ou désactiver le webhook"
                                    : "Réservé aux administrateurs",
                                },
                                {
                                  label: "Régénérer URL et secret",
                                  onSelect: () => {
                                    if (
                                      window.confirm(
                                        "Régénérer l'URL et le secret ? L'ancienne URL cesse de fonctionner."
                                      )
                                    ) {
                                      regenerateWebhookMutation.mutate(webhook.id);
                                    }
                                  },
                                  disabled: !isAdmin || regenerateWebhookMutation.isPending,
                                  title: isAdmin ? "Régénérer URL et secret" : "Réservé aux administrateurs",
                                },
                                webhook.signature_enabled
                                  ? {
                                      label: "Retirer la signature",
                                      onSelect: () => secretMutation.mutate({ id: webhook.id, secret: null }),
                                      disabled: !isAdmin || secretMutation.isPending,
                                      title: isAdmin
                                        ? "Retirer la signature : l'URL seule suffira"
                                        : "Réservé aux administrateurs",
                                    }
                                  : {
                                      label: "Générer un secret",
                                      onSelect: () =>
                                        secretMutation.mutate({ id: webhook.id, secret: randomSecret() }),
                                      disabled: !isAdmin || secretMutation.isPending,
                                      title: isAdmin
                                        ? "Générer un secret et exiger la signature HMAC"
                                        : "Réservé aux administrateurs",
                                    },
                                {
                                  label: "Supprimer le webhook",
                                  danger: true,
                                  onSelect: () => {
                                    if (window.confirm("Supprimer ce webhook ?")) {
                                      deleteWebhookMutation.mutate(webhook.id);
                                    }
                                  },
                                  disabled: !isAdmin || deleteWebhookMutation.isPending,
                                  title: isAdmin ? "Supprimer le webhook" : "Réservé aux administrateurs",
                                },
                              ]}
                            />
                          </div>
                        </div>

                        <div
                          className="mono"
                          style={{
                            fontSize: 11,
                            marginTop: 8,
                            padding: "6px 9px",
                            background: "var(--raised)",
                            border: "1px solid var(--rule)",
                            borderRadius: "var(--r-xs)",
                            wordBreak: "break-all",
                            color: "var(--muted)",
                          }}
                        >
                          {url}
                        </div>

                        {secretHere && (
                          <div
                            style={{
                              marginTop: 10,
                              padding: "9px 11px",
                              borderRadius: "var(--r-sm)",
                              border: "1px solid var(--signal)",
                              background: "var(--signal-soft)",
                            }}
                          >
                            <div className="eyebrow" style={{ color: "var(--signal)" }}>
                              Secret affiché une seule fois — copiez-le maintenant
                            </div>
                            <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
                              <code
                                className="mono"
                                style={{ fontSize: 11, flex: 1, wordBreak: "break-all", color: "var(--paper)" }}
                              >
                                {secretHere}
                              </code>
                              <button
                                className="btn sm"
                                onClick={() => copy(secretHere, "Secret HMAC")}
                                title="Copier le secret"
                              >
                                <Copy size={11} /> Copier
                              </button>
                              <button
                                className="btn ghost sm"
                                onClick={() => setRevealedSecret(null)}
                                title="Masquer le secret"
                              >
                                Masquer
                              </button>
                            </div>
                            <div style={{ color: "var(--muted)", fontSize: 11.5, marginTop: 6 }}>
                              Chaque appel doit alors porter{" "}
                              <code className="mono">
                                X-Workless-Signature: sha256=HMAC(corps brut, secret)
                              </code>
                              . Sans elle, le webhook répond 401.
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Section>

              <Section title="Commande prête">
                <div className="card" style={{ padding: "12px 14px" }}>
                  {firstWebhook === null ? (
                    <Empty>Créez un webhook pour obtenir une commande curl prête.</Empty>
                  ) : (
                    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                      <pre
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          flex: 1,
                          margin: 0,
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-all",
                          color: "var(--muted)",
                          lineHeight: 1.6,
                        }}
                      >
                        {curlCommand}
                      </pre>
                      <button className="btn sm" onClick={() => copy(curlCommand, "Commande curl")}>
                        <Copy size={11} /> Copier
                      </button>
                    </div>
                  )}
                </div>
              </Section>
            </>
          )}

          {tab === "settings" && (
            <Section title="Réglages">
              <div className="card">
                <WorkflowSettings
                  key={workflow.rev ?? workflow.updated_at}
                  workflow={workflow}
                  saving={updateMutation.isPending}
                  saveError={updateMutation.isError ? errorMessage(updateMutation.error) : null}
                  onSave={(payload) => updateMutation.mutate(payload)}
                />
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
