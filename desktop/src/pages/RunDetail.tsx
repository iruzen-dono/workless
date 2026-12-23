import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { executionsApi } from "../lib/api";
import { openRunWindow } from "../lib/windows";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDate, fmtDuration, fmtRelative, isTerminal, statusInk, statusLabel } from "../lib/format";
import type { ComparisonStep, ExecutionStepResult, JsonObject } from "../lib/types";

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

function stepSoft(status: string): string {
  const ink = statusInk(status);
  return ink === "idle" ? "var(--raised)" : `var(--${ink}-soft)`;
}

function countByStatus(results: ExecutionStepResult[]): { status: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const result of results) counts.set(result.status, (counts.get(result.status) ?? 0) + 1);
  return Array.from(counts, ([status, count]) => ({ status, count }));
}

function comparisonDiffers(step: ComparisonStep): boolean {
  return (
    step.left.status !== step.right.status ||
    step.left.attempts !== step.right.attempts ||
    step.left.error_message !== step.right.error_message ||
    !step.same_input ||
    !step.same_output
  );
}

function BackLink() {
  return (
    <Link
      to="/runs"
      style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, marginBottom: 8 }}
    >
      <ArrowLeft size={11} /> Exécutions
    </Link>
  );
}

function MetaPill({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="pill idle" title={title}>
      {children}
    </span>
  );
}

function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
        marginBottom: 8,
      }}
    >
      <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{children}</h2>
      {aside}
    </div>
  );
}

function JsonBlock({ value, muted = false }: { value: JsonObject | null; muted?: boolean }) {
  const empty = value === null;
  return (
    <pre
      className="mono"
      style={{
        margin: 0,
        padding: "10px 12px",
        background: "var(--ground)",
        border: "1px solid var(--rule)",
        fontSize: 11,
        lineHeight: 1.5,
        color: empty ? "var(--faint)" : muted ? "var(--muted)" : "var(--paper)",
        overflow: "auto",
        maxHeight: 260,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      }}
    >
      {empty ? "—" : JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** The run as one line: every step result is a clickable segment coloured by its state. */
function StepRibbon({
  steps,
  onJump,
}: {
  steps: ExecutionStepResult[];
  onJump: (result: ExecutionStepResult) => void;
}) {
  const [hovered, setHovered] = useState<ExecutionStepResult | null>(null);

  if (steps.length === 0) return null;

  const counts = countByStatus(steps);

  return (
    <div className="card" style={{ padding: "12px 14px", marginBottom: 14 }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 10,
        }}
      >
        <span className="eyebrow">ruban des étapes</span>
        <span style={{ color: "var(--faint)", fontSize: 11 }}>
          {steps.length} étape{steps.length > 1 ? "s" : ""} · cliquez un segment pour sauter à sa carte
        </span>
      </div>

      <div
        aria-label="Ruban des étapes"
        style={{ display: "flex", gap: 3, alignItems: "stretch", height: 20 }}
      >
        {steps.map((result, index) => {
          const ink = statusInk(result.status);
          const label = result.step?.label ?? `Étape #${result.step_id}`;
          const title = `${String(index + 1).padStart(2, "0")} · ${label} — ${statusLabel(result.status)} · ${stepDuration(result)}`;

          return (
            <button
              key={result.id}
              type="button"
              onClick={() => onJump(result)}
              onMouseEnter={() => setHovered(result)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(result)}
              onBlur={() => setHovered(null)}
              title={title}
              aria-label={`Aller à l'étape ${index + 1}, ${label}, ${statusLabel(result.status)}`}
              style={{
                flex: 1,
                minWidth: 8,
                height: "100%",
                padding: 0,
                border: 0,
                borderRadius: "var(--r-xs)",
                background: `var(--${ink})`,
                opacity: result.status === "pending" ? 0.35 : result.status === "skipped" ? 0.5 : 1,
                cursor: "pointer",
                transition: "opacity var(--fast) var(--ease), transform var(--fast) var(--ease)",
                transform: hovered?.id === result.id ? "scaleY(1.25)" : undefined,
              }}
            />
          );
        })}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          marginTop: 9,
          minHeight: 17,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {counts.map(({ status, count }) => (
            <span
              key={status}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                color: "var(--faint)",
                fontSize: 10.5,
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: `var(--${statusInk(status)})`,
                }}
              />
              {count} {statusLabel(status)}
            </span>
          ))}
        </div>
        <span
          style={{
            color: hovered ? "var(--paper)" : "var(--faint)",
            fontSize: 11,
            minWidth: 0,
            maxWidth: "60%",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {hovered
            ? `${hovered.step?.label ?? `Étape #${hovered.step_id}`} — ${statusLabel(hovered.status)} · ${stepDuration(hovered)}`
            : "survolez un segment pour son détail"}
        </span>
      </div>
    </div>
  );
}

function StepCard({ result, index }: { result: ExecutionStepResult; index: number }) {
  const ink = statusInk(result.status);
  const label = result.step?.label ?? `Étape #${result.step_id}`;
  const failed = result.status === "failed";

  return (
    <div
      id={`run-step-${result.id}`}
      className="card"
      style={{
        marginBottom: 8,
        borderLeft: `2px solid var(--${ink})`,
        scrollMarginTop: 16,
      }}
    >
      <div style={{ padding: "12px 14px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                className="mono"
                style={{
                  fontSize: 10.5,
                  lineHeight: 1.5,
                  padding: "1px 6px",
                  borderRadius: "var(--r-xs)",
                  border: "1px solid var(--rule)",
                  background: stepSoft(result.status),
                  color: `var(--${ink})`,
                }}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3
                style={{
                  fontSize: 13.5,
                  fontWeight: 600,
                  letterSpacing: "-0.005em",
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {label}
              </h3>
              {result.step?.step_type && (
                <span
                  className="mono"
                  style={{
                    fontSize: 10,
                    padding: "1px 6px",
                    borderRadius: "var(--r-xs)",
                    border: "1px solid var(--rule)",
                    background: "var(--raised)",
                    color: "var(--faint)",
                  }}
                >
                  {result.step.step_type}
                </span>
              )}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                flexWrap: "wrap",
                marginTop: 6,
                color: "var(--faint)",
                fontSize: 11,
              }}
            >
              <span className="mono">{stepDuration(result)}</span>
              <span>·</span>
              <span>
                tentative {result.attempt_number}
                {result.attempt_number > 1 ? "s" : ""}
              </span>
              {result.pass && result.pass > 1 && (
                <>
                  <span>·</span>
                  <span>passage {result.pass}</span>
                </>
              )}
              {result.started_at && (
                <>
                  <span>·</span>
                  <span title={fmtRelative(result.started_at)}>{fmtDate(result.started_at)}</span>
                </>
              )}
            </div>
          </div>

          <StatusPill status={result.status} />
        </div>

        {result.error_message && (
          <div
            style={{
              marginTop: 8,
              padding: "7px 9px",
              background: "var(--brick-soft)",
              border: "1px solid var(--rule)",
              color: "var(--brick)",
              fontSize: 11.5,
              lineHeight: 1.5,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {result.error_message}
          </div>
        )}

        <details style={{ marginTop: 10 }} open={failed}>
          <summary style={{ cursor: "pointer", fontSize: 11, color: "var(--faint)", userSelect: "none" }}>
            Données (sortie / entrée)
          </summary>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 10,
              marginTop: 8,
            }}
          >
            <div>
              <div className="eyebrow" style={{ marginBottom: 4 }}>
                sortie
              </div>
              <JsonBlock value={result.output_data} />
            </div>
            <div>
              <div className="eyebrow" style={{ marginBottom: 4 }}>
                entrée
              </div>
              <JsonBlock value={result.input_data} muted />
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className="btn sm ghost"
      disabled={disabled}
      onClick={onClick}
      title={title}
      style={{ width: "100%", height: 30, justifyContent: "flex-start" }}
    >
      {children}
    </button>
  );
}

function RunSkeleton() {
  return (
    <div>
      <div className="skeleton" style={{ height: 44, marginBottom: 14 }} />
      <div className="card" style={{ padding: 14, marginBottom: 14 }}>
        <div className="skeleton" style={{ width: 140, height: 10, marginBottom: 12 }} />
        <div className="skeleton" style={{ width: "100%", height: 18, marginBottom: 12 }} />
        <div className="skeleton" style={{ width: "38%", height: 10 }} />
      </div>
      {[0, 1, 2].map((row) => (
        <div key={row} className="card" style={{ padding: "14px 16px", marginBottom: 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div style={{ flex: 1 }}>
              <div className="skeleton" style={{ width: "38%", height: 12, marginBottom: 8 }} />
              <div className="skeleton" style={{ width: "22%", height: 9 }} />
            </div>
            <div className="skeleton" style={{ width: 74, height: 20, borderRadius: "var(--r-pill)" }} />
          </div>
        </div>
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [compareInput, setCompareInput] = useState("");
  const [compareWith, setCompareWith] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const run = useQuery({
    queryKey: ["execution", id],
    queryFn: () => executionsApi.get(id),
    enabled: validId,
  });

  const execution = run.data?.data;
  const status = execution?.status;

  const rawCompare = compareInput.trim();
  const parsedCompare = rawCompare === "" ? null : Number(rawCompare);
  const compareCandidate =
    parsedCompare !== null &&
    Number.isInteger(parsedCompare) &&
    parsedCompare > 0 &&
    parsedCompare !== id
      ? parsedCompare
      : null;

  const compare = useQuery({
    queryKey: ["execution-compare", id, compareWith],
    queryFn: () => executionsApi.compare(id, compareWith ?? undefined),
    enabled: validId && compareWith !== null,
  });

  // A new id is a new run: the previous run's notice and share link must not
  // bleed into it.
  useEffect(() => {
    setNotice(null);
    setShareUrl(null);
    setConfirmRevoke(false);
    setLive(false);
    setMenuOpen(false);
    setShowCompare(false);
    setCompareInput("");
    setCompareWith(null);
  }, [id]);

  // The actions menu closes on an outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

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

  const jumpToStep = (result: ExecutionStepResult) => {
    const target = document.getElementById(`run-step-${result.id}`);
    if (!target) return;
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  const submitCompare = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (compareCandidate === null) return;
    setCompareWith(compareCandidate);
  };

  if (!validId) {
    return (
      <div>
        <BackLink />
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
        <BackLink />
        <PageHeader eyebrow="02 — moteur" title="Exécution" />
        <ErrorCard
          message={`Impossible de charger cette exécution : ${(run.error as Error).message}`}
        />
      </div>
    );
  }

  if (run.isLoading || !execution) {
    return (
      <div>
        <BackLink />
        <PageHeader eyebrow="02 — moteur" title="Exécution" />
        <RunSkeleton />
      </div>
    );
  }

  const finished = isTerminal(execution.status);
  const active = ACTIVE_STATUSES.includes(execution.status);
  const failed = execution.status === "failed";
  const steps = execution.step_results ?? [];
  const logs = execution.logs ?? [];
  const workflowName = execution.workflow?.name ?? `Workflow #${execution.workflow_id}`;
  const comparison = compare.data?.data;
  const differingSteps = comparison ? comparison.steps.filter(comparisonDiffers) : [];

  return (
    <div>
      <BackLink />

      <PageHeader
        eyebrow={`02 — moteur · exécution #${execution.id}`}
        title={workflowName}
        actions={
          <>
            {failed && (
              <button
                className="btn sm primary"
                disabled={retry.isPending}
                onClick={() => retry.mutate()}
                title="Relancer en reprenant à l'étape en échec"
              >
                Réessayer
              </button>
            )}
            {active && (
              <button
                className="btn sm danger"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate()}
                title="Annuler cette exécution"
              >
                Annuler
              </button>
            )}
            <button
              className="btn sm"
              onClick={() =>
                void openRunWindow(execution.id, `${workflowName} — run #${execution.id}`)
              }
              title="Ouvre ce run dans sa propre fenêtre"
            >
              Fenêtre
            </button>
            <div ref={menuRef} style={{ position: "relative" }}>
              <button
                type="button"
                className="btn sm ghost"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Autres actions"
                title="Autres actions"
                onClick={() => setMenuOpen((open) => !open)}
                style={{ padding: "0 9px", fontSize: 14, letterSpacing: "0.04em" }}
              >
                ⋯
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Autres actions sur ce run"
                  className="card-raised anim-pop"
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 6px)",
                    zIndex: 30,
                    minWidth: 230,
                    padding: 6,
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    boxShadow: "var(--shadow-pop)",
                  }}
                >
                  {finished && !failed && (
                    <MenuItem
                      disabled={retry.isPending}
                      onClick={() => {
                        setMenuOpen(false);
                        retry.mutate();
                      }}
                      title="Relancer en reprenant à l'étape en échec, ou depuis le début"
                    >
                      Rejouer
                    </MenuItem>
                  )}
                  {finished && (
                    <>
                      <MenuItem
                        disabled={replay.isPending}
                        onClick={() => {
                          setMenuOpen(false);
                          replay.mutate();
                        }}
                        title="Rejoue la définition que ce run a utilisée, même si le workflow a changé"
                      >
                        Rejeu à l&apos;identique
                      </MenuItem>
                      <MenuItem
                        disabled={togglePin.isPending}
                        onClick={() => {
                          setMenuOpen(false);
                          togglePin.mutate();
                        }}
                        title={
                          execution.pinned_at
                            ? "Rend ce run à la purge de rétention"
                            : "Garde ce run : la purge de rétention ne le supprimera pas"
                        }
                      >
                        {execution.pinned_at ? "Désépingler" : "Épingler"}
                      </MenuItem>
                    </>
                  )}
                  {finished && <hr className="hairline" style={{ margin: "4px 0" }} />}
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false);
                      setShowCompare((open) => !open);
                    }}
                    title="Confronter ce run à un autre run du même workflow"
                  >
                    {showCompare ? "Masquer la comparaison" : "Comparer à un run…"}
                  </MenuItem>
                </div>
              )}
            </div>
          </>
        }
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <StatusPill status={execution.status} />
          {live && (
            <span className="pill ok">
              <span
                style={{
                  display: "inline-block",
                  width: 5,
                  height: 5,
                  borderRadius: "50%",
                  background: "currentColor",
                  animation: "skeletonPulse 1.4s ease-in-out infinite",
                }}
              />
              en direct
            </span>
          )}
          <MetaPill title="Déclencheur du run">
            déclencheur {TRIGGER_LABEL[execution.triggered_by] ?? execution.triggered_by}
          </MetaPill>
          <MetaPill title="Durée totale du run">durée {fmtDuration(execution.duration_ms)}</MetaPill>
          <MetaPill title={`Créé ${fmtRelative(execution.created_at)}`}>
            {fmtDate(execution.created_at)}
          </MetaPill>
          <Link
            to={`/workflows/${execution.workflow_id}`}
            className="pill idle"
            title="Ouvrir le workflow"
          >
            workflow #{execution.workflow_id}
          </Link>
          {execution.workflow_version_id != null && (
            <MetaPill title="Définition épinglée utilisée par ce run">
              version #{execution.workflow_version_id}
            </MetaPill>
          )}
          {execution.pinned_at && (
            <span
              className="pill ochre"
              title={`Épinglé le ${fmtDate(execution.pinned_at)}${
                execution.pin_note ? ` — ${execution.pin_note}` : ""
              }`}
            >
              épinglé
            </span>
          )}
        </div>
      </PageHeader>

      <div className="card" style={{ marginBottom: 12 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            padding: "8px 12px",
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
              className={`btn sm ${confirmRevoke ? "danger" : "ghost"}`}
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
          <span
            style={{
              marginLeft: "auto",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            {execution.share_active && <span className="pill signal">lien actif</span>}
            {execution.pinned_at && (
              <span
                className="eyebrow"
                style={{ textTransform: "none", letterSpacing: 0 }}
                title={execution.pin_note ?? undefined}
              >
                épinglé le {fmtDate(execution.pinned_at)}
                {execution.pin_note ? ` — ${execution.pin_note}` : ""}
              </span>
            )}
          </span>
        </div>

        {shareUrl && (
          <>
            <hr className="hairline" />
            <div style={{ padding: "10px 12px" }}>
              <label
                className="eyebrow"
                htmlFor="share-url"
                style={{ display: "block", marginBottom: 4 }}
              >
                lien de partage
              </label>
              <input
                id="share-url"
                className="input"
                readOnly
                value={shareUrl}
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Lien de partage du pack d'audit"
              />
              <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 4 }}>
                Toute personne qui détient ce lien lit le document sans compte ; « Révoquer le
                lien » l&apos;invalide pour tout le monde.
              </div>
            </div>
          </>
        )}
      </div>

      {notice && (
        <div
          className="card"
          role={notice.kind === "error" ? "alert" : "status"}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "9px 12px",
            marginBottom: 12,
            fontSize: 12.5,
            color: notice.kind === "error" ? "var(--brick)" : "var(--ok)",
            borderColor: notice.kind === "error" ? "var(--rule-strong)" : "var(--rule)",
            background: notice.kind === "error" ? "var(--brick-soft)" : "var(--ok-soft)",
          }}
        >
          <span style={{ minWidth: 0, flex: 1 }}>{notice.body}</span>
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => setNotice(null)}
            aria-label="Masquer le message"
            title="Masquer"
          >
            ×
          </button>
        </div>
      )}

      {execution.error_message && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={execution.error_message} />
        </div>
      )}

      <StepRibbon steps={steps} onJump={jumpToStep} />

      {showCompare && (
        <div className="card anim-in" style={{ padding: "12px 14px", marginBottom: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 10,
            }}
          >
            <div>
              <div className="eyebrow">comparer</div>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3 }}>
                Confronte ce run à un autre run : statut, tentatives, entrées et sorties.
              </div>
            </div>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => setShowCompare(false)}
              title="Fermer la comparaison"
            >
              Fermer
            </button>
          </div>

          <form
            onSubmit={submitCompare}
            style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
          >
            <label className="eyebrow" htmlFor="compare-with">
              numéro de run
            </label>
            <input
              id="compare-with"
              className="input"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              placeholder="ex. 42"
              value={compareInput}
              onChange={(event) => {
                setCompareInput(event.target.value);
                setCompareWith(null);
              }}
              style={{ width: 140, height: 30 }}
            />
            <button
              type="submit"
              className="btn sm"
              disabled={compareCandidate === null || compare.isFetching}
              title="Comparer ce run au run saisi"
            >
              Comparer
            </button>
            {rawCompare !== "" && compareCandidate === null && (
              <span style={{ color: "var(--brick)", fontSize: 11 }}>
                Choisissez un entier positif, différent de #{id}.
              </span>
            )}
          </form>

          {compareWith !== null && compare.isFetching && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginTop: 12,
                color: "var(--muted)",
                fontSize: 12,
              }}
            >
              <span className="spinner" /> Comparaison avec le run #{compareWith}…
            </div>
          )}

          {compare.isError && (
            <div style={{ marginTop: 12 }}>
              <ErrorCard
                message={`Comparaison impossible : ${(compare.error as Error).message}`}
              />
            </div>
          )}

          {comparison && (
            <div style={{ marginTop: 12 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                  marginBottom: 10,
                }}
              >
                <span className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>
                  run #{comparison.left.id}
                </span>
                <StatusPill status={comparison.left.status} />
                <span style={{ color: "var(--faint)" }}>↔</span>
                <Link to={`/runs/${comparison.right.id}`} className="mono" style={{ fontSize: 11 }}>
                  run #{comparison.right.id}
                </Link>
                <StatusPill status={comparison.right.status} />
                <span className={`pill ${comparison.same_definition ? "ok" : "ochre"}`}>
                  {comparison.same_definition ? "même définition" : "définition modifiée"}
                </span>
              </div>

              {comparison.first_divergence ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    padding: "8px 10px",
                    background: "var(--ochre-soft)",
                    border: "1px solid var(--rule)",
                    fontSize: 12,
                  }}
                >
                  <span className="eyebrow" style={{ color: "var(--ochre)" }}>
                    première divergence
                  </span>
                  <strong style={{ fontWeight: 600, color: "var(--paper)" }}>
                    {comparison.first_divergence.label ??
                      `Étape #${comparison.first_divergence.step_id}`}
                  </strong>
                  <span className="mono" style={{ fontSize: 11, color: "var(--ochre)" }}>
                    {comparison.first_divergence.left_status ?? "—"} →{" "}
                    {comparison.first_divergence.right_status ?? "—"}
                  </span>
                </div>
              ) : (
                <div style={{ color: "var(--ok)", fontSize: 12 }}>
                  Les deux runs s&apos;accordent sur le statut de chaque étape.
                </div>
              )}

              {differingSteps.length === 0 ? (
                <Empty>
                  Comportement identique sur les {comparison.steps.length} étape
                  {comparison.steps.length > 1 ? "s" : ""}.
                </Empty>
              ) : (
                <div style={{ marginTop: 10, overflowX: "auto" }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Étape</th>
                        <th>Ce run #{comparison.left.id}</th>
                        <th>Run #{comparison.right.id}</th>
                        <th>Écarts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {differingSteps.map((step) => (
                        <tr key={step.step_id}>
                          <td>
                            <div style={{ fontWeight: 550 }}>
                              {step.label ?? `Étape #${step.step_id}`}
                            </div>
                            {step.step_type && (
                              <span
                                className="mono"
                                style={{ fontSize: 10, color: "var(--faint)" }}
                              >
                                {step.step_type}
                              </span>
                            )}
                          </td>
                          <td>
                            {step.left.status ? (
                              <StatusPill status={step.left.status} />
                            ) : (
                              <span style={{ color: "var(--faint)" }}>—</span>
                            )}
                            <div
                              className="mono"
                              style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 3 }}
                            >
                              {step.left.attempts ?? "—"} tent. ·{" "}
                              {fmtDuration(step.left.duration_ms)}
                            </div>
                          </td>
                          <td>
                            {step.right.status ? (
                              <StatusPill status={step.right.status} />
                            ) : (
                              <span style={{ color: "var(--faint)" }}>—</span>
                            )}
                            <div
                              className="mono"
                              style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 3 }}
                            >
                              {step.right.attempts ?? "—"} tent. ·{" "}
                              {fmtDuration(step.right.duration_ms)}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                              {!step.same_input && <span className="pill idle">entrée</span>}
                              {!step.same_output && <span className="pill idle">sortie</span>}
                              {step.left.attempts !== step.right.attempts && (
                                <span className="pill ochre">tentatives</span>
                              )}
                              {step.left.status !== step.right.status && (
                                <span className="pill brick">statut</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <SectionTitle
        aside={
          <span style={{ color: "var(--faint)", fontSize: 11 }}>
            données repliées, ouvertes en cas d&apos;échec
          </span>
        }
      >
        Étapes ({steps.length})
      </SectionTitle>
      <div style={{ marginBottom: 22 }}>
        {steps.length === 0 && (
          <div className="card">
            <Empty>Aucune étape exécutée.</Empty>
          </div>
        )}
        {steps.map((result, index) => (
          <StepCard key={result.id} result={result} index={index} />
        ))}
      </div>

      <SectionTitle
        aside={
          logs.length > 0 ? (
            <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
              {logs.length} ligne{logs.length > 1 ? "s" : ""}
            </span>
          ) : undefined
        }
      >
        Logs ({logs.length})
      </SectionTitle>
      <div className="card">
        {logs.length === 0 && <Empty>Aucun log.</Empty>}
        {logs.map((log, index) => (
          <div
            key={log.id}
            style={{
              display: "grid",
              gridTemplateColumns: "62px 46px minmax(0, 1fr)",
              gap: 10,
              alignItems: "start",
              padding: "6px 12px",
              borderBottom: index === logs.length - 1 ? "none" : "1px solid var(--rule)",
              borderLeft: log.level === "error" ? "2px solid var(--brick)" : "2px solid transparent",
              background: log.level === "error" ? "var(--brick-soft)" : undefined,
              fontFamily: "var(--mono)",
              fontSize: 11.5,
              lineHeight: 1.55,
            }}
          >
            <span style={{ color: "var(--faint)" }}>{logTime(log.created_at)}</span>
            <span
              style={{
                color: LOG_INK[log.level] ?? "var(--faint)",
                textTransform: "uppercase",
                fontSize: 10,
                letterSpacing: "0.06em",
                paddingTop: 1,
              }}
            >
              {log.level}
            </span>
            <span
              style={{
                minWidth: 0,
                color: log.level === "debug" ? "var(--muted)" : "var(--paper)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {log.message}
              {log.data && (
                <details style={{ marginTop: 3 }}>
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
                      margin: "5px 0 2px",
                      padding: "8px 10px",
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
