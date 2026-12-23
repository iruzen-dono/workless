import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Copy,
  GitCompare,
  History,
  KeyRound,
  RefreshCw,
  Rocket,
  Trash2,
} from "lucide-react";
import {
  connectionsApi,
  executionsApi,
  stepsApi,
  webhooksApi,
  workflowsApi,
} from "../lib/api";
import type {
  Execution,
  Step,
  StepConnection,
  Webhook,
  Workflow,
  WorkflowDiffFieldChange,
  WorkflowDiffStepChange,
  WorkflowVersionDiff,
  WorkflowVersionRow,
} from "../lib/types";
import { getUser } from "../lib/session";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDate, fmtDuration, fmtRelative } from "../lib/format";

type WorkflowStatus = Workflow["status"];
type Tab = "steps" | "runs" | "versions" | "webhooks";

const TABS: { key: Tab; label: string }[] = [
  { key: "steps", label: "Étapes" },
  { key: "runs", label: "Exécutions" },
  { key: "versions", label: "Versions" },
  { key: "webhooks", label: "Webhooks" },
];

const STATUS_META: Record<WorkflowStatus, { label: string; ink: "ok" | "ochre" | "idle" | "signal" }> = {
  draft: { label: "brouillon", ink: "idle" },
  active: { label: "actif", ink: "ok" },
  paused: { label: "en pause", ink: "ochre" },
  archived: { label: "archivé", ink: "idle" },
};

const TRIGGER_TYPES = new Set<string>(["trigger", "webhook", "schedule"]);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "erreur inconnue";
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
    if (isFieldChange(value)) {
      rows.push({ key, from: value.from, to: value.to });
    } else if (typeof value === "object" && value !== null) {
      for (const [sub, inner] of Object.entries(value as Record<string, WorkflowDiffFieldChange>)) {
        rows.push({ key: `config.${sub}`, from: inner?.from, to: inner?.to });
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
    <div className="card" style={{ padding: "12px 14px", marginTop: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <div>
          <div className="eyebrow">
            <GitCompare size={11} style={{ verticalAlign: "-1px", marginRight: 4 }} />
            Diff {diff.from.version_number} → {diff.to.version_number}
          </div>
          <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 2 }}>
            {fmtDate(diff.from.created_at)} → {fmtDate(diff.to.created_at)}
          </div>
        </div>
        <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
          {summary.steps_added} + · {summary.steps_removed} − · {summary.steps_changed} ~ ·{" "}
          {summary.connections_added} liens+
        </span>
      </div>

      {total === 0 && <Empty>Aucune différence entre ces deux définitions.</Empty>}

      {diff.steps.added.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div className="eyebrow" style={{ color: "var(--ok)" }}>
            Étapes ajoutées
          </div>
          {diff.steps.added.map((step) => (
            <div key={step.id} className="mono" style={{ fontSize: 11, padding: "2px 0" }}>
              + {step.label ?? "—"}{" "}
              <span style={{ color: "var(--faint)" }}>{step.step_type ?? ""} #{step.id}</span>
            </div>
          ))}
        </div>
      )}

      {diff.steps.removed.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div className="eyebrow" style={{ color: "var(--brick)" }}>
            Étapes supprimées
          </div>
          {diff.steps.removed.map((step) => (
            <div key={step.id} className="mono" style={{ fontSize: 11, padding: "2px 0" }}>
              − {step.label ?? "—"}{" "}
              <span style={{ color: "var(--faint)" }}>{step.step_type ?? ""} #{step.id}</span>
            </div>
          ))}
        </div>
      )}

      {diff.steps.changed.length > 0 && (
        <div style={{ marginTop: 10 }}>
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
        <div style={{ marginTop: 10 }}>
          <div className="eyebrow">Liens</div>
          {diff.connections.added.map((connection, index) => (
            <div key={`a-${connection.from_step_id}-${connection.to_step_id}-${index}`} className="mono" style={{ fontSize: 11, color: "var(--ok)", padding: "2px 0" }}>
              + {stepLabelOf(connection.from_step_id, steps)} → {stepLabelOf(connection.to_step_id, steps)}
            </div>
          ))}
          {diff.connections.removed.map((connection, index) => (
            <div key={`r-${connection.from_step_id}-${connection.to_step_id}-${index}`} className="mono" style={{ fontSize: 11, color: "var(--brick)", padding: "2px 0" }}>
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
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
        <h2 style={{ fontSize: 14, fontWeight: 600 }}>{title}</h2>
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

  const [tab, setTab] = useState<Tab>("steps");
  const [notice, setNotice] = useState<{ kind: "ok" | "brick"; text: string } | null>(null);
  const [diffFrom, setDiffFrom] = useState<number | null>(null);
  const [diffTo, setDiffTo] = useState<number | null>(null);
  const [webhookStepId, setWebhookStepId] = useState<number | null>(null);
  const [secretId, setSecretId] = useState<number | null>(null);
  const [secretValue, setSecretValue] = useState("");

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
      navigate(`/runs/${res.data.id}`);
    },
    onError: (err) => setNotice({ kind: "brick", text: `Lancement impossible : ${errorMessage(err)}` }),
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
      setNotice({ kind: "ok", text: "Webhook créé : POSTez sur l'URL pour démarrer un run." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Création du webhook impossible : ${errorMessage(err)}` }),
  });

  const toggleWebhookMutation = useMutation({
    mutationFn: (id: number) => webhooksApi.toggle(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] }),
    onError: (err) => setNotice({ kind: "brick", text: `Mise à jour impossible : ${errorMessage(err)}` }),
  });

  const regenerateWebhookMutation = useMutation({
    mutationFn: (id: number) => webhooksApi.regenerate(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      setNotice({
        kind: "ok",
        text: `URL et secret régénérés. Nouveau secret : ${res.data.secret ?? "(non renvoyé)"}`,
      });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Régénération impossible : ${errorMessage(err)}` }),
  });

  const deleteWebhookMutation = useMutation({
    mutationFn: (id: number) => webhooksApi.delete(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      setNotice({ kind: "ok", text: "Webhook supprimé." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Suppression impossible : ${errorMessage(err)}` }),
  });

  const secretMutation = useMutation({
    mutationFn: ({ id, secret }: { id: number; secret: string | null }) => webhooksApi.setSecret(id, secret),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflow-webhooks", workflowId] });
      setSecretId(null);
      setSecretValue("");
      setNotice({
        kind: "ok",
        text: res.data.secret
          ? `Signature activée. Secret (affiché une seule fois) : ${res.data.secret}`
          : "Signature retirée : l'URL seule suffit à démarrer un run.",
      });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Signature impossible : ${errorMessage(err)}` }),
  });

  if (!validId) {
    return <ErrorCard message="Identifiant de workflow invalide." />;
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
      .catch(() => setNotice({ kind: "brick", text: `Copie impossible : clipboard refusé.` }));
  };

  const submitSecret = (event: FormEvent, webhook: Webhook) => {
    event.preventDefault();
    const value = secretValue.trim();
    if (value.length < 16) {
      setNotice({ kind: "brick", text: "Le secret doit faire au moins 16 caractères." });
      return;
    }
    setNotice(null);
    secretMutation.mutate({ id: webhook.id, secret: value });
  };

  const selectedWebhookStep =
    webhookStepId !== null && steps.some((step) => step.id === webhookStepId) ? webhookStepId : null;

  const runDiff = (from: number, to: number) => {
    if (from === to) {
      setNotice({ kind: "brick", text: "Choisissez deux versions différentes à comparer." });
      return;
    }
    setDiffFrom(from);
    setDiffTo(to);
  };

  const versionSelectValue = (value: number | null): string => (value === null ? "" : String(value));

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Link to="/workflows" className="btn ghost sm">
          <ArrowLeft size={12} /> Workflows
        </Link>
        <span className="eyebrow">02 — atelier · workflow #{workflowId}</span>
      </div>

      {workflowQuery.isError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={`Workflow illisible : ${errorMessage(workflowQuery.error)}`} />
          <button className="btn sm" style={{ marginTop: 8 }} onClick={() => void workflowQuery.refetch()}>
            Réessayer
          </button>
        </div>
      )}

      {workflowQuery.isLoading && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 12, padding: 12 }}>
          <span className="spinner" /> Chargement…
        </div>
      )}

      {workflow && (
        <PageHeader
          eyebrow={`workflow #${workflow.id} · ${STATUS_META[workflow.status].label}`}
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
                className="btn"
                disabled={executeMutation.isPending || steps.length === 0}
                onClick={() => executeMutation.mutate()}
                title={steps.length === 0 ? "Ajoutez une étape avant de lancer" : "Lancer une exécution manuelle"}
              >
                Lancer
              </button>
              <Link className="btn" to={`/workflows/${workflow.id}/build`}>
                Éditer dans le builder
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
            <span>Mis à jour {fmtRelative(workflow.updated_at)}</span>
            {workflow.description && <span>· {workflow.description}</span>}
          </div>
        </PageHeader>
      )}

      {notice && (
        <div
          role={notice.kind === "brick" ? "alert" : "status"}
          style={{
            marginBottom: 12,
            padding: "8px 10px",
            border: `1px solid ${notice.kind === "brick" ? "var(--brick)" : "var(--ok)"}`,
            background: notice.kind === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
            color: notice.kind === "brick" ? "var(--brick)" : "var(--ok)",
            fontSize: 12,
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
            alignItems: "center",
          }}
        >
          <span style={{ wordBreak: "break-all" }}>{notice.text}</span>
          <button className="btn ghost sm" onClick={() => setNotice(null)}>
            Fermer
          </button>
        </div>
      )}

      {workflow && (
        <>
          <div
            className="card"
            style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", marginBottom: 14 }}
          >
            <div style={{ padding: "9px 12px", borderRight: "1px solid var(--rule)" }}>
              <div className="eyebrow">Étapes</div>
              <div className="mono" style={{ fontSize: 18 }}>
                {stepsQuery.isLoading ? "…" : steps.length}
              </div>
            </div>
            <div style={{ padding: "9px 12px", borderRight: "1px solid var(--rule)" }}>
              <div className="eyebrow">Connexions</div>
              <div className="mono" style={{ fontSize: 18 }}>
                {connectionsQuery.isLoading ? "…" : connections.length}
              </div>
            </div>
            <div style={{ padding: "9px 12px", borderRight: "1px solid var(--rule)" }}>
              <div className="eyebrow">Concurrence max</div>
              <div className="mono" style={{ fontSize: 18 }}>
                {workflow.max_concurrent ?? "—"}
              </div>
            </div>
            <div style={{ padding: "9px 12px" }}>
              <div className="eyebrow">Dernière mise à jour</div>
              <div className="mono" style={{ fontSize: 12, marginTop: 4 }} title={fmtDate(workflow.updated_at)}>
                {fmtRelative(workflow.updated_at)}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 2, borderBottom: "1px solid var(--rule)", marginBottom: 14 }}>
            {TABS.map((entry) => {
              const active = tab === entry.key;
              return (
                <button
                  key={entry.key}
                  className="btn ghost sm"
                  onClick={() => setTab(entry.key)}
                  aria-pressed={active}
                  style={{
                    borderBottom: active ? "2px solid var(--signal)" : "2px solid transparent",
                    color: active ? "var(--paper)" : "var(--muted)",
                    borderRadius: 0,
                    height: 30,
                  }}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>

          {tab === "steps" && (
            <>
              <Section
                title="Étapes"
                actions={
                  <Link className="btn sm" to={`/workflows/${workflow.id}/build`}>
                    Éditer dans le builder
                  </Link>
                }
              >
                <div className="card">
                  {stepsQuery.isError && (
                    <div style={{ padding: 10 }}>
                      <ErrorCard message={`Étapes illisibles : ${errorMessage(stepsQuery.error)}`} />
                    </div>
                  )}
                  {stepsQuery.isLoading && <Empty>Chargement…</Empty>}
                  {stepsQuery.data && steps.length === 0 && (
                    <Empty>
                      Ce workflow n&apos;a aucune étape. Ouvrez le builder pour en ajouter.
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
                            <td className="mono">{step.id}</td>
                            <td>
                              <strong>{stepName(step)}</strong>
                            </td>
                            <td>
                              <span className={`pill ${TRIGGER_TYPES.has(step.step_type) ? "signal" : "idle"}`}>
                                {step.step_type}
                              </span>
                            </td>
                            <td className="mono" style={{ color: "var(--faint)", fontSize: 11, maxWidth: 360 }}>
                              <code style={{ wordBreak: "break-all" }}>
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

              <Section title="Connexions">
                <div className="card">
                  {connectionsQuery.isError && (
                    <div style={{ padding: 10 }}>
                      <ErrorCard message={`Connexions illisibles : ${errorMessage(connectionsQuery.error)}`} />
                    </div>
                  )}
                  {connectionsQuery.isLoading && <Empty>Chargement…</Empty>}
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
                                className="btn sm danger"
                                disabled={deleteConnectionMutation.isPending}
                                onClick={() => {
                                  if (window.confirm("Supprimer cette connexion ?")) {
                                    deleteConnectionMutation.mutate(connection.id);
                                  }
                                }}
                                title="Supprimer la connexion"
                              >
                                <Trash2 size={11} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Section>
            </>
          )}

          {tab === "runs" && (
            <Section
              title="Exécutions"
              actions={
                <Link to="/runs" style={{ fontSize: 11 }}>
                  toutes les exécutions →
                </Link>
              }
            >
              <div className="card">
                {executionsQuery.isError && (
                  <div style={{ padding: 10 }}>
                    <ErrorCard message={`Exécutions illisibles : ${errorMessage(executionsQuery.error)}`} />
                  </div>
                )}
                {executionsQuery.isLoading && <Empty>Chargement…</Empty>}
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
                          <td className="mono">
                            <Link to={`/runs/${run.id}`}>{run.id}</Link>
                          </td>
                          <td>
                            <StatusPill status={run.status} />
                          </td>
                          <td style={{ color: "var(--muted)" }}>{run.triggered_by}</td>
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
                    className="btn sm ghost"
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
                    <div style={{ padding: 10 }}>
                      <ErrorCard message={`Versions illisibles : ${errorMessage(versionsQuery.error)}`} />
                    </div>
                  )}
                  {versionsQuery.isLoading && (
                    <div style={{ padding: 18, display: "flex", gap: 8, alignItems: "center", color: "var(--muted)", fontSize: 12 }}>
                      <span className="spinner" /> Chargement…
                    </div>
                  )}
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
                            <td className="mono">
                              v{version.version_number}
                              {version.is_current && (
                                <span className="pill ok" style={{ marginLeft: 6 }}>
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
                            <td>
                              <div style={{ display: "flex", gap: 4, justifyContent: "flex-end", flexWrap: "wrap" }}>
                                <button
                                  className="btn sm ghost"
                                  onClick={() => setDiffFrom(version.id)}
                                  title="Choisir comme version de départ du diff"
                                  style={{
                                    borderColor: diffFrom === version.id ? "var(--signal)" : "transparent",
                                    color: diffFrom === version.id ? "var(--signal)" : undefined,
                                  }}
                                >
                                  départ
                                </button>
                                <button
                                  className="btn sm ghost"
                                  onClick={() => setDiffTo(version.id)}
                                  title="Choisir comme version d'arrivée du diff"
                                  style={{
                                    borderColor: diffTo === version.id ? "var(--signal)" : "transparent",
                                    color: diffTo === version.id ? "var(--signal)" : undefined,
                                  }}
                                >
                                  arrivée
                                </button>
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
                                  {restoreMutation.isPending ? "…" : "Restaurer"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Section>

              <Section title="Comparer deux versions">
                <div
                  className="card"
                  style={{ padding: "10px 12px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}
                >
                  <label className="eyebrow" htmlFor="diff-from">
                    De
                  </label>
                  <select
                    id="diff-from"
                    className="input"
                    style={{ width: 140 }}
                    value={versionSelectValue(diffFrom)}
                    onChange={(event) => setDiffFrom(event.target.value === "" ? null : Number(event.target.value))}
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
                    style={{ width: 140 }}
                    value={versionSelectValue(diffTo)}
                    onChange={(event) => setDiffTo(event.target.value === "" ? null : Number(event.target.value))}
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
                  <div style={{ marginTop: 8 }}>
                    <ErrorCard message={`Diff impossible : ${errorMessage(diffQuery.error)}`} />
                  </div>
                )}
                {diffQuery.isFetching && (
                  <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", color: "var(--muted)", fontSize: 12 }}>
                    <span className="spinner" /> Calcul du diff…
                  </div>
                )}
                {diffQuery.data && diffFrom !== null && diffTo !== null && diffFrom !== diffTo && (
                  <DiffView diff={diffQuery.data.data} steps={steps} />
                )}
              </Section>
            </>
          )}

          {tab === "webhooks" && (
            <>
              <Section title="Webhooks">
                <div className="card" style={{ padding: "10px 12px", marginBottom: 8 }}>
                  <div style={{ color: "var(--muted)", fontSize: 12, marginBottom: 8 }}>
                    Un webhook entrant démarre un run à chaque POST sur son URL. Le corps JSON devient
                    l&apos;entrée de la première étape.
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <label className="eyebrow" htmlFor="webhook-step">
                      Étape du trigger
                    </label>
                    <select
                      id="webhook-step"
                      className="input"
                      style={{ width: 240 }}
                      value={webhookStepId === null ? "" : String(webhookStepId)}
                      onChange={(event) =>
                        setWebhookStepId(event.target.value === "" ? null : Number(event.target.value))
                      }
                    >
                      <option value="">— aucune (trigger du workflow) —</option>
                      {steps.map((step) => (
                        <option key={step.id} value={step.id}>
                          #{step.id} · {stepName(step)}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn"
                      disabled={createWebhookMutation.isPending || selectedWebhookStep === null}
                      onClick={() => {
                        if (selectedWebhookStep !== null) createWebhookMutation.mutate(selectedWebhookStep);
                      }}
                      title={
                        selectedWebhookStep === null
                          ? "Choisissez l'étape trigger (webhook) à laquelle attacher l'URL"
                          : "Créer un webhook pour cette étape"
                      }
                    >
                      Créer le webhook
                    </button>
                  </div>
                </div>

                <div className="card">
                  {webhooksQuery.isError && (
                    <div style={{ padding: 10 }}>
                      <ErrorCard message={`Webhooks illisibles : ${errorMessage(webhooksQuery.error)}`} />
                    </div>
                  )}
                  {webhooksQuery.isLoading && <Empty>Chargement…</Empty>}
                  {webhooksQuery.data && webhooks.length === 0 && (
                    <Empty>Aucun webhook pour ce workflow.</Empty>
                  )}
                  {webhooks.map((webhook) => {
                    const url = `${window.location.origin}/api/webhook/${webhook.token}`;
                    const editingSecret = secretId === webhook.id;
                    return (
                      <div key={webhook.id} style={{ padding: "10px 12px", borderBottom: "1px solid var(--rule)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span className={`pill ${webhook.is_active ? "ok" : "idle"}`}>
                              {webhook.is_active ? "actif" : "inactif"}
                            </span>
                            <span className={`pill ${webhook.signature_enabled ? "signal" : "idle"}`}>
                              {webhook.signature_enabled ? "signature HMAC" : "sans signature"}
                            </span>
                            <span className="mono" style={{ color: "var(--faint)", fontSize: 11 }}>
                              étape #{webhook.step_id}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            <button className="btn sm" onClick={() => copy(url, "URL du webhook")} title="Copier l'URL">
                              <Copy size={11} /> URL
                            </button>
                            <button
                              className="btn sm ghost"
                              disabled={!isAdmin || toggleWebhookMutation.isPending}
                              onClick={() => toggleWebhookMutation.mutate(webhook.id)}
                              title={isAdmin ? "Activer ou désactiver le webhook" : "Réservé aux administrateurs"}
                            >
                              {webhook.is_active ? "Désactiver" : "Activer"}
                            </button>
                            <button
                              className="btn sm ghost"
                              disabled={!isAdmin || regenerateWebhookMutation.isPending}
                              onClick={() => {
                                if (window.confirm("Régénérer l'URL et le secret ? L'ancienne URL cesse de fonctionner.")) {
                                  regenerateWebhookMutation.mutate(webhook.id);
                                }
                              }}
                              title={isAdmin ? "Régénérer URL et secret" : "Réservé aux administrateurs"}
                            >
                              <KeyRound size={11} /> Régénérer
                            </button>
                            <button
                              className="btn sm ghost"
                              disabled={!isAdmin}
                              onClick={() => {
                                setSecretValue("");
                                setSecretId(editingSecret ? null : webhook.id);
                              }}
                              title={
                                !isAdmin
                                  ? "Réservé aux administrateurs"
                                  : webhook.signature_enabled
                                    ? "Retirer la signature"
                                    : "Protéger par signature HMAC"
                              }
                            >
                              {webhook.signature_enabled ? "Retirer signature" : "Signature"}
                            </button>
                            <button
                              className="btn sm danger"
                              disabled={!isAdmin || deleteWebhookMutation.isPending}
                              onClick={() => {
                                if (window.confirm("Supprimer ce webhook ?")) deleteWebhookMutation.mutate(webhook.id);
                              }}
                              title={isAdmin ? "Supprimer le webhook" : "Réservé aux administrateurs"}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>

                        <div
                          className="mono"
                          style={{
                            fontSize: 11,
                            marginTop: 6,
                            padding: "5px 8px",
                            background: "var(--raised)",
                            border: "1px solid var(--rule)",
                            wordBreak: "break-all",
                          }}
                        >
                          {url}
                        </div>

                        {editingSecret && (
                          <form onSubmit={(event) => submitSecret(event, webhook)} style={{ marginTop: 8 }}>
                            <label className="eyebrow" htmlFor={`secret-${webhook.id}`}>
                              Secret HMAC (16 caractères minimum)
                            </label>
                            <div style={{ display: "flex", gap: 6, marginTop: 4, alignItems: "center" }}>
                              <input
                                id={`secret-${webhook.id}`}
                                className="input"
                                style={{ flex: 1 }}
                                value={secretValue}
                                onChange={(event) => setSecretValue(event.target.value)}
                                placeholder="secret de signature"
                                autoComplete="off"
                              />
                              <button
                                type="submit"
                                className="btn primary"
                                disabled={secretMutation.isPending || secretValue.trim().length < 16}
                              >
                                Enregistrer
                              </button>
                              {webhook.signature_enabled && (
                                <button
                                  type="button"
                                  className="btn ghost"
                                  disabled={secretMutation.isPending}
                                  onClick={() => secretMutation.mutate({ id: webhook.id, secret: null })}
                                >
                                  Retirer
                                </button>
                              )}
                              <button type="button" className="btn ghost" onClick={() => setSecretId(null)}>
                                Annuler
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Section>

              <Section title="Commandes prêtes">
                <div className="card" style={{ padding: "10px 12px" }}>
                  <div className="eyebrow" style={{ marginBottom: 4 }}>
                    Curl (premier webhook)
                  </div>
                  {webhooks.length === 0 ? (
                    <Empty>Créez un webhook pour obtenir une commande curl prête.</Empty>
                  ) : (
                    <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                      <code
                        className="mono"
                        style={{ fontSize: 11, flex: 1, wordBreak: "break-all", color: "var(--muted)" }}
                      >
                        curl -X POST {window.location.origin}/api/webhook/{webhooks[0].token} -H &apos;Content-Type:
                        application/json&apos; -d &apos;{"{"} &quot;text&quot;: &quot;bonjour&quot; {"}"}&apos;
                      </code>
                      <button
                        className="btn sm"
                        onClick={() =>
                          copy(
                            `curl -X POST ${window.location.origin}/api/webhook/${webhooks[0].token} -H 'Content-Type: application/json' -d '{"text":"bonjour"}'`,
                            "Commande curl"
                          )
                        }
                      >
                        <Copy size={11} /> Copier
                      </button>
                    </div>
                  )}
                </div>
              </Section>
            </>
          )}
        </>
      )}

      {!workflow && !workflowQuery.isLoading && !workflowQuery.isError && (
        <Empty>
          <History size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
          Workflow introuvable.
        </Empty>
      )}
    </div>
  );
}
