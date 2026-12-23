import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { executionsApi, workflowsApi } from "../lib/api";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDate, fmtDuration, fmtRelative, isTerminal, statusInk, statusLabel } from "../lib/format";
import type { Execution } from "../lib/types";

/** The statuses a run can hold, in the order a run walks them. */
const STATUS_FILTERS = [
  "",
  "pending",
  "running",
  "paused",
  "completed",
  "completed_with_errors",
  "failed",
  "cancelled",
];

/** A run that can still move: only these are streamed. */
const ACTIVE_STATUSES = ["pending", "running", "paused"];

const TRIGGER_LABEL: Record<string, string> = {
  manual: "manuel",
  webhook: "webhook",
  schedule: "planification",
};

function isActive(status: string): boolean {
  return ACTIVE_STATUSES.includes(status);
}

/** The 2px rule on the left edge of a row: the run's state, read down the column. */
function ruleInk(status: string): string {
  if (status === "cancelled") return "var(--rule-strong)";
  return `var(--${statusInk(status)})`;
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

  return (
    <div>
      <PageHeader
        eyebrow="02 — moteur"
        title="Exécutions"
        actions={
          <button
            className="btn sm"
            onClick={() => void runs.refetch()}
            disabled={runs.isFetching}
            title="Relire la page courante"
          >
            Rafraîchir
          </button>
        }
      >
        Chaque ligne est un run ; le filet de gauche donne l&apos;état. Les runs en cours se mettent à jour
        tout seuls.
      </PageHeader>

      <div className="card" style={{ marginBottom: 12 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "6px 14px",
            padding: "8px 12px",
          }}
        >
          <span className="eyebrow">filtrer</span>
          {STATUS_FILTERS.map((value) => (
            <button
              key={value || "all"}
              className="linkish"
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              style={{
                fontFamily: "var(--mono)",
                fontSize: 11,
                color: status === value ? "var(--paper)" : "var(--muted)",
                borderBottom: status === value ? "2px solid var(--signal)" : "2px solid transparent",
                paddingBottom: 1,
              }}
            >
              {value === "" ? "toutes" : statusLabel(value)}
            </button>
          ))}
          <select
            className="input"
            aria-label="Filtrer par workflow"
            value={workflowId}
            onChange={(event) => {
              setWorkflowId(event.target.value);
              setPage(1);
            }}
            style={{ width: 220, height: 26, marginLeft: "auto" }}
          >
            <option value="">tous les workflows</option>
            {(workflows.data?.data ?? []).map((workflow) => (
              <option key={workflow.id} value={String(workflow.id)}>
                {workflow.name}
              </option>
            ))}
          </select>
        </div>
        <hr className="hairline" />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 12px" }}>
          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--faint)" }}>
            {runs.data && !runs.isPlaceholderData
              ? `${total} exécution${total > 1 ? "s" : ""}`
              : "—"}
          </span>
          {runs.isFetching && <span className="eyebrow">actualisation…</span>}
          <span
            style={{
              marginLeft: "auto",
              fontFamily: "var(--mono)",
              fontSize: 11,
              color: "var(--faint)",
            }}
          >
            page {page} / {lastPage}
          </span>
        </div>
      </div>

      {actionError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={actionError.message} />
        </div>
      )}

      <div className="card">
        {runs.isError && (
          <div style={{ padding: 12 }}>
            <ErrorCard
              message={`Impossible de charger les exécutions : ${(runs.error as Error).message}`}
            />
          </div>
        )}

        {runs.isLoading && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 18 }}>
            <span className="spinner" />
            <span style={{ color: "var(--faint)", fontSize: 12 }}>Chargement…</span>
          </div>
        )}

        {runs.data && rows.length === 0 && (
          <Empty>
            Aucune exécution{status || workflowId ? " pour ce filtre" : ""}. Lancez un workflow pour
            voir apparaître un run ici.
          </Empty>
        )}

        {runs.data && rows.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Workflow</th>
                <th>Statut</th>
                <th>Déclencheur</th>
                <th>Durée</th>
                <th>Quand</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((execution) => (
                <tr key={execution.id}>
                  <td
                    className="mono"
                    style={{ borderLeft: `2px solid ${ruleInk(execution.status)}` }}
                  >
                    <Link to={`/runs/${execution.id}`}>{execution.id}</Link>
                  </td>
                  <td style={{ maxWidth: 340, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <Link to={`/workflows/${execution.workflow_id}`}>
                      {execution.workflow?.name ?? `Workflow #${execution.workflow_id}`}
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
                  <td>
                    <StatusPill status={execution.status} />
                  </td>
                  <td style={{ color: "var(--muted)", fontSize: 11 }}>
                    {TRIGGER_LABEL[execution.triggered_by] ?? execution.triggered_by}
                  </td>
                  <td className="mono">{fmtDuration(execution.duration_ms)}</td>
                  <td>
                    <div className="mono" style={{ fontSize: 11 }}>
                      {fmtDate(execution.created_at)}
                    </div>
                    <div style={{ color: "var(--faint)", fontSize: 11 }}>
                      {fmtRelative(execution.created_at)}
                    </div>
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <div style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>
                      <Link to={`/runs/${execution.id}`} style={{ fontSize: 11 }}>
                        ouvrir
                      </Link>
                      {isTerminal(execution.status) && (
                        <button
                          className="linkish"
                          style={{ fontSize: 11 }}
                          disabled={retry.isPending}
                          onClick={() => retry.mutate(execution.id)}
                          title="Rejouer cette exécution : reprend à l'étape en échec, ou depuis le début"
                        >
                          rejouer
                        </button>
                      )}
                      {isActive(execution.status) && (
                        <button
                          className="linkish"
                          style={{ fontSize: 11, color: "var(--brick)" }}
                          disabled={cancel.isPending}
                          onClick={() => cancel.mutate(execution.id)}
                          title="Annuler cette exécution"
                        >
                          annuler
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {runs.data && total > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 8,
            marginTop: 10,
          }}
        >
          <button
            className="btn sm"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            précédent
          </button>
          <button
            className="btn sm"
            disabled={page >= lastPage}
            onClick={() => setPage((current) => current + 1)}
          >
            suivant
          </button>
        </div>
      )}
    </div>
  );
}
