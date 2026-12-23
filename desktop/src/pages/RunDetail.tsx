import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { executionsApi } from "../lib/api";
import { openRunWindow } from "../lib/windows";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDate, fmtDuration, fmtRelative, isTerminal, statusInk, statusLabel } from "../lib/format";
import type { ExecutionStepResult, JsonObject } from "../lib/types";

const TRIGGER_LABEL: Record<string, string> = {
  manual: "manuel",
  webhook: "webhook",
  schedule: "planification",
};

const ACTIVE_STATUSES = ["pending", "running", "paused"];

const LOG_INK: Record<string, string> = {
  info: "var(--muted)",
  debug: "var(--faint)",
  warn: "var(--ochre)",
  error: "var(--brick)",
};

/** How long a step took: the gap between its two timestamps, or up to now. */
function stepDuration(result: ExecutionStepResult): string {
  if (!result.started_at) return "—";
  const start = new Date(result.started_at).getTime();
  const end = result.completed_at ? new Date(result.completed_at).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end)) return "—";
  return fmtDuration(Math.max(0, end - start));
}

function logTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("fr-FR");
}

function JsonBlock({ value, muted = false }: { value: JsonObject | null; muted?: boolean }) {
  const empty = value === null;
  return (
    <pre
      className="mono"
      style={{
        margin: 0,
        padding: 8,
        background: "var(--ground)",
        border: "1px solid var(--rule)",
        fontSize: 11,
        lineHeight: 1.45,
        color: empty ? "var(--faint)" : muted ? "var(--muted)" : "var(--paper)",
        overflow: "auto",
        maxHeight: 240,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      }}
    >
      {empty ? "—" : JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** The run as one line: every step result is a segment, coloured by its state. */
function RunRibbon({ steps }: { steps: ExecutionStepResult[] }) {
  if (steps.length === 0) return null;

  return (
    <div style={{ display: "flex", gap: 2, marginBottom: 14 }}>
      {steps.map((result) => (
        <div
          key={result.id}
          title={`${result.step?.label ?? `Étape #${result.step_id}`} — ${statusLabel(result.status)}`}
          style={{
            flex: 1,
            minWidth: 6,
            height: 6,
            background: `var(--${statusInk(result.status)})`,
            opacity: result.status === "pending" ? 0.4 : 1,
          }}
        />
      ))}
    </div>
  );
}

type Notice = { kind: "ok" | "error"; body: ReactNode };

export default function RunDetail() {
  const params = useParams();
  const id = Number(params.id);
  const validId = Number.isInteger(id) && id > 0;
  const qc = useQueryClient();

  const [live, setLive] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [auditBusy, setAuditBusy] = useState(false);

  const run = useQuery({
    queryKey: ["execution", id],
    queryFn: () => executionsApi.get(id),
    enabled: validId,
  });

  const execution = run.data?.data;
  const status = execution?.status;

  // A new id is a new run: the previous run's notice and share link must not
  // bleed into it.
  useEffect(() => {
    setNotice(null);
    setShareUrl(null);
    setConfirmRevoke(false);
    setLive(false);
  }, [id]);

  // Live view: the stream pushes a full execution payload on each change and
  // closes itself once the run reaches a terminal status. From that point on
  // the fetched snapshot is final.
  useEffect(() => {
    if (!validId || !status || isTerminal(status)) return;

    const stop = executionsApi.stream(
      id,
      (snapshot) => {
        qc.setQueryData(["execution", id], { data: snapshot });
        // The badge means "frames are arriving", not "we opened a connection".
        setLive(!isTerminal(snapshot.status));
      },
      () => setLive(false)
    );

    return () => stop();
  }, [validId, id, status, qc]);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["execution", id] });
    void qc.invalidateQueries({ queryKey: ["runs"] });
  };

  const retry = useMutation({
    mutationFn: () => executionsApi.retry(id),
    onSuccess: (result) => {
      setNotice({
        kind: "ok",
        body: (
          <>
            {result.resumed_from_step_id
              ? `Rejeu lancé depuis l'étape #${result.resumed_from_step_id}`
              : "Rejeu lancé depuis le début"}
            {" — "}
            <Link to={`/runs/${result.data.id}`}>voir le run #{result.data.id}</Link>
          </>
        ),
      });
      invalidate();
    },
    onError: (error: Error) => setNotice({ kind: "error", body: error.message }),
  });

  // Replays the definition this run used, on a copy of the graph: the current
  // workflow may have changed since, which is exactly what `retry` does not fix.
  const replay = useMutation({
    mutationFn: () => executionsApi.replay(id),
    onSuccess: (result) => {
      setNotice({
        kind: "ok",
        body: (
          <>
            Rejeu à l&apos;identique lancé —{" "}
            <Link to={`/runs/${result.data.id}`}>voir le run #{result.data.id}</Link>
          </>
        ),
      });
      invalidate();
    },
    onError: (error: Error) => setNotice({ kind: "error", body: error.message }),
  });

  // Retention deletes finished runs on a schedule. Pinning is the answer: the
  // run stays, and the page says so instead of letting it vanish quietly.
  const togglePin = useMutation({
    mutationFn: async () => {
      const wasPinned = Boolean(execution?.pinned_at);
      await (wasPinned ? executionsApi.unpin(id) : executionsApi.pin(id));
      return { wasPinned };
    },
    onSuccess: ({ wasPinned }) => {
      setNotice({
        kind: "ok",
        body: wasPinned
          ? "Exécution désépinglée : la rétention s'applique de nouveau."
          : "Exécution épinglée : la purge de rétention ne la supprimera pas.",
      });
      invalidate();
    },
    onError: (error: Error) => setNotice({ kind: "error", body: error.message }),
  });

  const cancel = useMutation({
    mutationFn: () => executionsApi.cancel(id),
    onSuccess: () => {
      setNotice({ kind: "ok", body: "Exécution annulée." });
      invalidate();
    },
    onError: (error: Error) => setNotice({ kind: "error", body: error.message }),
  });

  // A link that opens the audit document without an account. It is copied rather
  // than shown: the whole point is to paste it into a ticket or an email.
  const share = useMutation({
    mutationFn: () => executionsApi.shareAudit(id),
    onSuccess: async (result) => {
      setShareUrl(result.data.url);
      try {
        await navigator.clipboard.writeText(result.data.url);
        setNotice({ kind: "ok", body: `Lien copié — valable ${result.data.days} jours.` });
      } catch {
        // The clipboard can be blocked; the link is still in the field below.
        setNotice({
          kind: "ok",
          body: `Lien créé — valable ${result.data.days} jours. Copiez-le depuis le champ ci-dessous.`,
        });
      }
      // The page now knows a live link exists, so it can offer to revoke it.
      invalidate();
    },
    onError: (error: Error) => setNotice({ kind: "error", body: error.message }),
  });

  const revoke = useMutation({
    mutationFn: () => executionsApi.revokeAudit(id),
    onSuccess: () => {
      setConfirmRevoke(false);
      setShareUrl(null);
      setNotice({ kind: "ok", body: "Lien révoqué — toute URL déjà envoyée répond 404." });
      invalidate();
    },
    onError: (error: Error) => {
      setConfirmRevoke(false);
      setNotice({ kind: "error", body: error.message });
    },
  });

  // The audit pack is a blob download; fetch() carries the bearer token, an
  // anchor does not.
  const downloadAudit = async () => {
    setAuditBusy(true);
    try {
      const blob = await executionsApi.audit(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `workless-execution-${id}.audit.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice({ kind: "ok", body: "Pack d'audit téléchargé." });
    } catch (error) {
      setNotice({ kind: "error", body: (error as Error).message });
    } finally {
      setAuditBusy(false);
    }
  };

  // The document is fetched as a blob and opened from a local URL: a new tab
  // cannot send the bearer token, and the file has to survive the tab.
  const openAuditDocument = async () => {
    setAuditBusy(true);
    try {
      const blob = await executionsApi.auditDocument(id);
      const url = URL.createObjectURL(new Blob([blob], { type: "text/html;charset=utf-8" }));
      window.open(url, "_blank", "noopener");
      // Give the tab time to load the blob before releasing it.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      setNotice({ kind: "error", body: (error as Error).message });
    } finally {
      setAuditBusy(false);
    }
  };

  if (!validId) {
    return (
      <div>
        <PageHeader eyebrow="02 — moteur" title="Exécution" />
        <ErrorCard message="Identifiant d'exécution invalide." />
      </div>
    );
  }

  // A purged run or an id from another workspace answers 404: without this
  // branch the page would say "Chargement…" forever.
  if (run.isError) {
    return (
      <div>
        <PageHeader eyebrow="02 — moteur" title="Exécution" />
        <ErrorCard
          message={`Impossible de charger cette exécution : ${(run.error as Error).message}`}
        />
        <div style={{ marginTop: 12, fontSize: 12 }}>
          <Link to="/runs">← retour aux exécutions</Link>
        </div>
      </div>
    );
  }

  if (run.isLoading || !execution) {
    return (
      <div>
        <PageHeader eyebrow="02 — moteur" title="Exécution" />
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "18px 0" }}>
          <span className="spinner" />
          <span style={{ color: "var(--faint)", fontSize: 12 }}>Chargement…</span>
        </div>
      </div>
    );
  }

  const finished = isTerminal(execution.status);
  const active = ACTIVE_STATUSES.includes(execution.status);
  const steps = execution.step_results ?? [];
  const logs = execution.logs ?? [];

  return (
    <div>
      <div style={{ marginBottom: 6 }}>
        <Link to="/runs" style={{ fontSize: 11 }}>
          ← Exécutions
        </Link>
      </div>

      <PageHeader
        eyebrow={`02 — moteur · exécution #${execution.id}`}
        title={execution.workflow?.name ?? `Workflow #${execution.workflow_id}`}
        actions={
          <>
            {finished && (
              <>
                <button
                  className="btn sm primary"
                  disabled={retry.isPending}
                  onClick={() => retry.mutate()}
                  title="Relancer en reprenant à l'étape en échec"
                >
                  Rejouer
                </button>
                <button
                  className="btn sm"
                  disabled={replay.isPending}
                  onClick={() => replay.mutate()}
                  title="Rejoue la définition que ce run a utilisée, même si le workflow a changé"
                >
                  Rejeu à l&apos;identique
                </button>
                <button
                  className="btn sm"
                  disabled={togglePin.isPending}
                  onClick={() => togglePin.mutate()}
                  title={
                    execution.pinned_at
                      ? "Rend ce run à la purge de rétention"
                      : "Garde ce run : la purge de rétention ne le supprimera pas"
                  }
                >
                  {execution.pinned_at ? "Désépingler" : "Épingler"}
                </button>
              </>
            )}
            {active && (
              <button
                className="btn sm danger"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                Annuler
              </button>
            )}
            <button
              className="btn sm"
              onClick={() =>
                void openRunWindow(
                  execution.id,
                  `${execution.workflow?.name ?? `Workflow #${execution.workflow_id}`} — run #${execution.id}`
                )
              }
              title="Ouvre ce run dans sa propre fenêtre"
            >
              Fenêtre
            </button>
          </>
        }
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <StatusPill status={execution.status} />
          <span>
            déclenché par {TRIGGER_LABEL[execution.triggered_by] ?? execution.triggered_by}
          </span>
          <span>· {fmtDuration(execution.duration_ms)}</span>
          <span title={fmtRelative(execution.created_at)}>· {fmtDate(execution.created_at)}</span>
          <span>
            · <Link to={`/workflows/${execution.workflow_id}`}>workflow #{execution.workflow_id}</Link>
          </span>
          {live && (
            <span className="pill ok" style={{ gap: 4 }}>
              <span
                style={{ display: "inline-block", width: 5, height: 5, background: "currentColor" }}
              />
              en direct
            </span>
          )}
        </span>
      </PageHeader>

      <div
        className="card"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          padding: "8px 12px",
          marginBottom: 12,
        }}
      >
        <span className="eyebrow">preuve</span>
        <button
          className="btn sm"
          disabled={auditBusy}
          onClick={() => void downloadAudit()}
          title="Le JSON complet : définition, entrées, résultats, logs"
        >
          Pack d&apos;audit
        </button>
        <button
          className="btn sm"
          disabled={auditBusy}
          onClick={() => void openAuditDocument()}
          title="Le même pack, en document imprimable"
        >
          Document
        </button>
        <button
          className="btn sm"
          disabled={share.isPending}
          onClick={() => share.mutate()}
          title="Créer un lien signé, ouvrable sans compte, valable quelques jours"
        >
          Partager
        </button>
        {/* Only when a link is live: a revoke button on a run nobody shared is
            a button that can only do nothing. Revoking is irreversible for every
            link already sent, so it takes two clicks. */}
        {execution.share_active && (
          <button
            className="btn sm ghost"
            style={confirmRevoke ? { color: "var(--brick)" } : undefined}
            disabled={revoke.isPending}
            onClick={() => {
              if (!confirmRevoke) {
                setConfirmRevoke(true);
                return;
              }
              revoke.mutate();
            }}
            title="Invalide toutes les URL de partage déjà émises pour ce run"
          >
            {confirmRevoke ? "Confirmer la révocation" : "Révoquer le lien"}
          </button>
        )}
        {execution.pinned_at && (
          <span
            className="eyebrow"
            style={{ marginLeft: "auto", textTransform: "none", letterSpacing: 0 }}
          >
            épinglé le {fmtDate(execution.pinned_at)}
            {execution.pin_note ? ` — ${execution.pin_note}` : ""}
          </span>
        )}
      </div>

      {notice && (
        <div
          className="card"
          role={notice.kind === "error" ? "alert" : "status"}
          style={{
            padding: "8px 12px",
            marginBottom: 12,
            fontSize: 12,
            color: notice.kind === "error" ? "var(--brick)" : "var(--ok)",
            borderColor: notice.kind === "error" ? "var(--brick)" : "var(--rule-strong)",
          }}
        >
          {notice.body}
        </div>
      )}

      {shareUrl && (
        <div style={{ marginBottom: 12 }}>
          <div className="eyebrow" style={{ marginBottom: 4 }}>
            lien de partage
          </div>
          <input
            className="input"
            readOnly
            value={shareUrl}
            onFocus={(event) => event.currentTarget.select()}
            aria-label="Lien de partage du pack d'audit"
          />
          <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 4 }}>
            Toute personne qui détient ce lien lit le document sans compte ; « Révoquer le lien »
            l&apos;invalide pour tout le monde.
          </div>
        </div>
      )}

      {execution.error_message && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={execution.error_message} />
        </div>
      )}

      <RunRibbon steps={steps} />

      <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Étapes ({steps.length})</h2>
      <div className="card" style={{ marginBottom: 18 }}>
        {steps.length === 0 && <Empty>Aucune étape exécutée.</Empty>}
        {steps.map((result, index) => (
          <div
            key={result.id}
            style={{
              padding: "10px 12px",
              borderBottom: index === steps.length - 1 ? "none" : "1px solid var(--rule)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 12,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span className="mono" style={{ color: "var(--faint)", marginRight: 8 }}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {result.step?.label ?? `Étape #${result.step_id}`}
                  {result.step?.step_type && (
                    <span
                      className="mono"
                      style={{ color: "var(--faint)", marginLeft: 8, fontSize: 11 }}
                    >
                      {result.step.step_type}
                    </span>
                  )}
                </div>
                <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 3 }}>
                  {result.attempt_number} tentative{result.attempt_number > 1 ? "s" : ""} ·{" "}
                  {stepDuration(result)}
                  {result.pass && result.pass > 1 ? ` · passage ${result.pass}` : ""}
                  {result.started_at ? ` · ${fmtDate(result.started_at)}` : ""}
                </div>
              </div>
              <StatusPill status={result.status} />
            </div>

            {result.error_message && (
              <div
                style={{
                  marginTop: 6,
                  padding: "4px 6px",
                  background: "var(--brick-soft)",
                  color: "var(--brick)",
                  fontSize: 11,
                }}
              >
                {result.error_message}
              </div>
            )}

            <details style={{ marginTop: 8 }} open={result.status === "failed"}>
              <summary style={{ cursor: "pointer", fontSize: 11, color: "var(--faint)" }}>
                Données (sortie / entrée)
              </summary>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
                  gap: 8,
                  marginTop: 8,
                }}
              >
                <div>
                  <div className="eyebrow" style={{ marginBottom: 3 }}>
                    sortie
                  </div>
                  <JsonBlock value={result.output_data} />
                </div>
                <div>
                  <div className="eyebrow" style={{ marginBottom: 3 }}>
                    entrée
                  </div>
                  <JsonBlock value={result.input_data} muted />
                </div>
              </div>
            </details>
          </div>
        ))}
      </div>

      <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Logs ({logs.length})</h2>
      <div className="card">
        {logs.length === 0 && <Empty>Aucun log.</Empty>}
        {logs.map((log) => (
          <div
            key={log.id}
            style={{
              display: "flex",
              gap: 8,
              padding: "3px 12px",
              fontFamily: "var(--mono)",
              fontSize: 11,
              lineHeight: 1.5,
            }}
          >
            <span style={{ color: "var(--faint)", flexShrink: 0 }}>{logTime(log.created_at)}</span>
            <span
              style={{
                width: 44,
                flexShrink: 0,
                textTransform: "uppercase",
                color: LOG_INK[log.level] ?? "var(--faint)",
              }}
            >
              {log.level}
            </span>
            <span
              style={{
                minWidth: 0,
                color: "var(--paper)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {log.message}
              {log.data && (
                <details style={{ marginTop: 2 }}>
                  <summary
                    style={{
                      cursor: "pointer",
                      color: "var(--faint)",
                      fontFamily: "var(--mono)",
                      fontSize: 11,
                    }}
                  >
                    données
                  </summary>
                  <pre
                    className="mono"
                    style={{
                      margin: "4px 0 0",
                      padding: 6,
                      background: "var(--ground)",
                      border: "1px solid var(--rule)",
                      fontSize: 11,
                      color: "var(--muted)",
                      overflow: "auto",
                      maxHeight: 180,
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                    }}
                  >
                    {JSON.stringify(log.data, null, 2)}
                  </pre>
                </details>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
