import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { executionsApi, workflowsApi } from "../lib/api";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDate, fmtDuration, fmtRelative, isTerminal, statusInk } from "../lib/format";
import type { Execution } from "../lib/types";

/** The statuses a run can hold, in the order a run walks them. */
const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Tous les statuts" },
  { value: "pending", label: "En attente" },
  { value: "running", label: "En cours" },
  { value: "paused", label: "En pause" },
  { value: "completed", label: "Terminé" },
  { value: "completed_with_errors", label: "Terminé avec erreurs" },
  { value: "failed", label: "Échoué" },
  { value: "cancelled", label: "Annulé" },
];

/** A run that can still move: only these are streamed. */
const ACTIVE_STATUSES = ["pending", "running", "paused"];

const TRIGGER_LABEL: Record<string, string> = {
  manual: "manuel",
  webhook: "webhook",
  schedule: "planification",
};

const CELL: CSSProperties = { padding: "11px 12px", verticalAlign: "middle" };

function isActive(status: string): boolean {
  return ACTIVE_STATUSES.includes(status);
}

/** The 2px rule on the left edge of a row: the run's state, read down the column. */
function ruleInk(status: string): string {
  if (status === "cancelled") return "var(--rule-strong)";
  return `var(--${statusInk(status)})`;
}

/** The secondary actions of a row, behind the "…" menu. */
function RowMenu({
  executionId,
  canRetry,
  canCancel,
  retryPending,
  cancelPending,
  onRetry,
  onCancel,
}: {
  executionId: number;
  canRetry: boolean;
  canCancel: boolean;
  retryPending: boolean;
  cancelPending: boolean;
  onRetry: (id: number) => void;
  onCancel: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const close = () => setOpen(false);
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || buttonRef.current?.contains(target))) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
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
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    // The menu is portalled to <body> so the card's overflow: hidden cannot clip it.
    const estimatedHeight = 42;
    const below = rect.bottom + 6;
    const top = below + estimatedHeight > window.innerHeight ? Math.max(8, rect.top - estimatedHeight - 6) : below;
    setCoords({ top, right: Math.max(8, window.innerWidth - rect.right) });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="btn sm ghost"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Plus d'actions pour l'exécution #${executionId}`}
        title="Plus d'actions"
        onClick={toggle}
        style={{ width: 28, padding: 0, fontSize: 14, lineHeight: 1 }}
      >
        …
      </button>
      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Actions pour l'exécution #${executionId}`}
            className="card-raised anim-pop"
            style={{
              position: "fixed",
              top: coords.top,
              right: coords.right,
              zIndex: 80,
              minWidth: 156,
              padding: 4,
            }}
          >
            {canRetry && (
              <button
                type="button"
                role="menuitem"
                className="btn sm ghost"
                disabled={retryPending}
                onClick={() => {
                  setOpen(false);
                  onRetry(executionId);
                }}
                title="Rejouer cette exécution : reprend à l'étape en échec, ou depuis le début"
                style={{ width: "100%", justifyContent: "flex-start" }}
              >
                Rejouer
              </button>
            )}
            {canCancel && (
              <button
                type="button"
                role="menuitem"
                className="btn sm ghost"
                disabled={cancelPending}
                onClick={() => {
                  setOpen(false);
                  onCancel(executionId);
                }}
                title="Annuler cette exécution"
                style={{ width: "100%", justifyContent: "flex-start", color: "var(--brick)" }}
              >
                Annuler
              </button>
            )}
          </div>,
          document.body
        )}
    </>
  );
}

/** Block skeleton shown while the first page loads — the table's rhythm, empty. */
function RunListSkeleton() {
  const widths = [54, 42, 64, 48, 58, 38, 50, 46];
  return (
    <div role="status" aria-label="Chargement des exécutions">
      {widths.map((width, index) => (
        <div
          key={index}
          style={{
            display: "grid",
            gridTemplateColumns: "52px minmax(120px, 1.6fr) 112px 96px 70px 84px 96px",
            alignItems: "center",
            gap: 14,
            padding: "14px 14px",
            borderBottom: index === widths.length - 1 ? "none" : "1px solid var(--rule)",
          }}
        >
          <div className="skeleton" style={{ height: 10, width: 26 }} />
          <div className="skeleton" style={{ height: 12, width: `${width}%` }} />
          <div className="skeleton" style={{ height: 18, width: 76, borderRadius: "var(--r-pill)" }} />
          <div className="skeleton" style={{ height: 9, width: 58 }} />
          <div className="skeleton" style={{ height: 10, width: 42 }} />
          <div className="skeleton" style={{ height: 10, width: 64 }} />
          <div className="skeleton" style={{ height: 24, width: 84, justifySelf: "end" }} />
        </div>
      ))}
    </div>
  );
}

export default function Runs() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const [workflowId, setWorkflowId] = useState("");
  const [page, setPage] = useState(1);
  const [live, setLive] = useState<Record<number, Execution>>({});

  const workflows = useQuery({ queryKey: ["workflows"], queryFn: () => workflowsApi.list() });

  const params: Record<string, string> = { page: String(page), per_page: "25" };
  if (status) params.status = status;
  if (workflowId) params.workflow_id = workflowId;

  const runs = useQuery({
    queryKey: ["runs", "list", { status, workflowId, page }],
    queryFn: () => executionsApi.all(params),
    placeholderData: (previous) => previous,
  });

  const retry = useMutation({
    mutationFn: (id: number) => executionsApi.retry(id),
    onSuccess: () => {
      // The snapshot we streamed is older than the new run's state.
      setLive({});
      void qc.invalidateQueries({ queryKey: ["runs"] });
    },
  });

  const cancel = useMutation({
    mutationFn: (id: number) => executionsApi.cancel(id),
    onSuccess: () => {
      setLive({});
      void qc.invalidateQueries({ queryKey: ["runs"] });
    },
  });

  const rows = (runs.data?.data ?? []).map((execution) => live[execution.id] ?? execution);

  // Runs still walking get their own SSE stream, so a workflow started from the
  // builder stops saying "pending" here without a reload. Only the active rows
  // are streamed: a finished run cannot change any more.
  const activeIds = rows
    .filter((execution) => isActive(execution.status))
    .map((execution) => execution.id)
    .join(",");

  useEffect(() => {
    if (!activeIds) return;

    const stops = activeIds.split(",").map((rawId) => {
      const id = Number(rawId);

      return executionsApi.stream(id, (snapshot) => {
        setLive((previous) => ({ ...previous, [id]: snapshot }));
        // The row just reached a terminal status: the list (total, filters) is
        // now one page behind unless we ask the API again.
        if (isTerminal(snapshot.status)) {
          void qc.invalidateQueries({ queryKey: ["runs"] });
        }
      });
    });

    return () => stops.forEach((stop) => stop());
  }, [activeIds, qc]);

  const total = runs.data?.total ?? 0;
  const lastPage = runs.data?.last_page ?? 1;
  const actionError = (retry.error ?? cancel.error) as Error | null;
  const filtered = status !== "" || workflowId !== "";

  const resetFilters = () => {
    setStatus("");
    setWorkflowId("");
    setPage(1);
  };

  return (
    <div>
      <PageHeader eyebrow="02 — moteur" title="Exécutions">
        Chaque ligne est un run ; le filet de gauche donne l&apos;état. Les runs en cours se mettent à jour
        tout seuls.
      </PageHeader>

      <div
        className="card"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          padding: "8px 10px",
          marginBottom: 12,
        }}
      >
        <span className="eyebrow" style={{ marginRight: 4 }}>
          filtrer
        </span>
        <select
          className="input"
          aria-label="Filtrer par statut"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          style={{ width: 190, height: 30, fontSize: 12 }}
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value || "all"} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className="input"
          aria-label="Filtrer par workflow"
          value={workflowId}
          onChange={(event) => {
            setWorkflowId(event.target.value);
            setPage(1);
          }}
          style={{ width: 220, height: 30, fontSize: 12 }}
        >
          <option value="">Tous les workflows</option>
          {(workflows.data?.data ?? []).map((workflow) => (
            <option key={workflow.id} value={String(workflow.id)}>
              {workflow.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn sm ghost"
          style={{ marginLeft: "auto" }}
          onClick={() => void runs.refetch()}
          disabled={runs.isFetching}
          title="Relire la page courante"
        >
          <RefreshCw size={12} /> {runs.isFetching ? "Actualisation…" : "Rafraîchir"}
        </button>
      </div>

      {actionError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={actionError.message} />
        </div>
      )}

      <div className="card">
        {runs.isError ? (
          <div style={{ padding: 12 }}>
            <ErrorCard
              message={`Impossible de charger les exécutions : ${(runs.error as Error).message}`}
            />
            <button
              type="button"
              className="btn sm"
              style={{ marginTop: 8 }}
              onClick={() => void runs.refetch()}
            >
              Réessayer
            </button>
          </div>
        ) : (
          <>
            {runs.isLoading && <RunListSkeleton />}

            {runs.data && rows.length === 0 && (
              <Empty>
                {filtered ? (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                    <span>Aucune exécution ne correspond à ces filtres.</span>
                    <button type="button" className="btn sm ghost" onClick={resetFilters}>
                      Réinitialiser les filtres
                    </button>
                  </div>
                ) : (
                  <>
                    Aucune exécution pour l&apos;instant. Lancez un workflow pour voir apparaître un run
                    ici.
                  </>
                )}
              </Empty>
            )}

            {runs.data && rows.length > 0 && (
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ paddingLeft: 14 }}>#</th>
                    <th>Workflow</th>
                    <th>Statut</th>
                    <th>Déclencheur</th>
                    <th>Durée</th>
                    <th>Quand</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((execution) => {
                    const terminal = isTerminal(execution.status);
                    const active = isActive(execution.status);
                    const workflowName = execution.workflow?.name ?? `Workflow #${execution.workflow_id}`;

                    return (
                      <tr key={execution.id}>
                        <td
                          className="mono"
                          style={{
                            ...CELL,
                            borderLeft: `2px solid ${ruleInk(execution.status)}`,
                          }}
                        >
                          <Link
                            to={`/runs/${execution.id}`}
                            style={{
                              fontSize: 11.5,
                              fontVariantNumeric: "tabular-nums",
                              color: "var(--muted)",
                            }}
                          >
                            #{execution.id}
                          </Link>
                        </td>
                        <td
                          style={{
                            ...CELL,
                            maxWidth: 360,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <Link
                            to={`/workflows/${execution.workflow_id}`}
                            title={workflowName}
                            style={{
                              display: "block",
                              fontSize: 13.5,
                              fontWeight: 500,
                              color: "var(--paper)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {workflowName}
                          </Link>
                          {execution.error_message && (
                            <div
                              style={{
                                color: "var(--brick)",
                                fontSize: 11,
                                marginTop: 2,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                              title={execution.error_message}
                            >
                              {execution.error_message}
                            </div>
                          )}
                        </td>
                        <td style={CELL}>
                          <StatusPill status={execution.status} />
                        </td>
                        <td
                          style={{
                            ...CELL,
                            color: "var(--muted)",
                            fontFamily: "var(--mono)",
                            fontSize: 10.5,
                            letterSpacing: "0.06em",
                            textTransform: "uppercase",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {TRIGGER_LABEL[execution.triggered_by] ?? execution.triggered_by}
                        </td>
                        <td
                          className="mono"
                          style={{
                            ...CELL,
                            fontSize: 11.5,
                            fontVariantNumeric: "tabular-nums",
                            color: "var(--muted)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {fmtDuration(execution.duration_ms)}
                        </td>
                        <td
                          style={{
                            ...CELL,
                            color: "var(--faint)",
                            fontSize: 11.5,
                            whiteSpace: "nowrap",
                          }}
                          title={fmtDate(execution.created_at)}
                        >
                          {fmtRelative(execution.created_at)}
                        </td>
                        <td style={{ ...CELL, textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <Link
                              to={`/runs/${execution.id}`}
                              className="btn sm ghost"
                              title="Ouvrir le détail de l'exécution"
                            >
                              ouvrir
                            </Link>
                            {(terminal || active) && (
                              <RowMenu
                                executionId={execution.id}
                                canRetry={terminal}
                                canCancel={active}
                                retryPending={retry.isPending}
                                cancelPending={cancel.isPending}
                                onRetry={(id) => retry.mutate(id)}
                                onCancel={(id) => cancel.mutate(id)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {runs.data && total > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "9px 12px",
                  borderTop: "1px solid var(--rule)",
                }}
              >
                <span
                  className="mono"
                  style={{
                    fontSize: 11,
                    color: "var(--faint)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {runs.isPlaceholderData
                    ? "—"
                    : `${total} exécution${total > 1 ? "s" : ""}`}
                </span>
                {runs.isFetching && !runs.isLoading && <span className="eyebrow">actualisation…</span>}
                <div
                  style={{
                    marginLeft: "auto",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    className="btn sm ghost"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    title="Page précédente"
                  >
                    ← précédent
                  </button>
                  <span
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: "var(--muted)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    page {page} / {lastPage}
                  </span>
                  <button
                    type="button"
                    className="btn sm ghost"
                    disabled={page >= lastPage}
                    onClick={() => setPage((current) => current + 1)}
                    title="Page suivante"
                  >
                    suivant →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
