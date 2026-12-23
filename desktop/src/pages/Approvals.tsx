import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { approvalsApi, type Approval } from "../lib/api";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtDate, fmtRelative } from "../lib/format";

function approvalInk(status: Approval["status"]): "ok" | "brick" | "ochre" | "idle" {
  switch (status) {
    case "approved":
      return "ok";
    case "rejected":
      return "brick";
    case "pending":
      return "ochre";
    case "expired":
    case "cancelled":
      return "idle";
  }
}

function approvalLabel(status: Approval["status"]): string {
  switch (status) {
    case "approved":
      return "approuvée";
    case "rejected":
      return "rejetée";
    case "pending":
      return "en attente";
    case "expired":
      return "expirée";
    case "cancelled":
      return "annulée";
  }
}

export default function Approvals() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});

  const pending = useQuery({
    queryKey: ["approvals", "pending"],
    queryFn: () => approvalsApi.pending(),
    refetchInterval: 15_000,
  });

  const history = useQuery({
    queryKey: ["approvals", "history", page],
    queryFn: () => approvalsApi.list(page),
    placeholderData: (previous) => previous,
  });

  const respond = useMutation({
    mutationFn: ({ id, decision, note }: { id: number; decision: "approved" | "rejected"; note?: string }) =>
      approvalsApi.respond(id, decision, note),
    onSuccess: (_data, vars) => {
      setNotes((prev) => {
        const next = { ...prev };
        delete next[vars.id];
        return next;
      });
      setExpanded((current) => (current === vars.id ? null : current));
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      void qc.invalidateQueries({ queryKey: ["runs"] });
      void qc.invalidateQueries({ queryKey: ["metrics"] });
    },
  });

  const pendingRows = pending.data?.data ?? [];
  const historyRows = history.data?.data ?? [];
  const meta = history.data?.meta;

  return (
    <div>
      <PageHeader
        eyebrow="02 — moteur"
        title="Approbations"
        actions={
          <button
            className="btn sm"
            disabled={pending.isFetching || history.isFetching}
            onClick={() => {
              void pending.refetch();
              void history.refetch();
            }}
          >
            {pending.isFetching || history.isFetching ? "Actualisation…" : "Actualiser"}
          </button>
        }
      >
        Les runs qui attendent une décision humaine avant de continuer.
      </PageHeader>

      {respond.isError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={respond.error?.message ?? "La décision n’a pas pu être enregistrée."} />
        </div>
      )}

      <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
        En attente
        {pendingRows.length > 0 && <span className="pill ochre">{pendingRows.length}</span>}
      </h2>

      {pending.isError ? (
        <div style={{ marginBottom: 20 }}>
          <ErrorCard message={`Demandes en attente illisibles : ${pending.error?.message ?? "erreur inconnue"}`} />
        </div>
      ) : (
        <div className="card" style={{ marginBottom: 20 }}>
          {pending.isLoading && <Empty>Chargement…</Empty>}
          {!pending.isLoading && pendingRows.length === 0 && (
            <Empty>Aucune demande en attente. Tout est traité.</Empty>
          )}
          {pendingRows.map((a, index) => {
            const last = index === pendingRows.length - 1;
            const busy = respond.isPending && respond.variables?.id === a.id;
            const sending = busy ? respond.variables?.decision : undefined;
            const snapshot = a.input_snapshot;
            const hasSnapshot = snapshot !== undefined && snapshot !== null && Object.keys(snapshot).length > 0;

            return (
              <div
                key={a.id}
                style={{
                  padding: "12px 14px",
                  borderBottom: last ? "none" : "1px solid var(--rule)",
                  display: "flex",
                  gap: 14,
                  alignItems: "flex-start",
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13 }}>{a.step_label ?? "Approbation"}</strong>
                    <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
                      dans
                    </span>
                    <Link to={`/workflows/${a.workflow_id}`} style={{ fontSize: 13 }}>
                      {a.workflow_name ?? `workflow #${a.workflow_id}`}
                    </Link>
                    <span className="eyebrow">{fmtRelative(a.requested_at)}</span>
                  </div>

                  {a.message && (
                    <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 4 }}>{a.message}</p>
                  )}

                  <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 4 }}>
                    demandée le {fmtDate(a.requested_at)}
                    {a.expires_at ? ` · expire le ${fmtDate(a.expires_at)}` : ""}
                  </div>

                  {hasSnapshot && (
                    <>
                      <button
                        className="linkish"
                        style={{ fontSize: 11, marginTop: 6 }}
                        onClick={() => setExpanded((current) => (current === a.id ? null : a.id))}
                      >
                        {expanded === a.id ? "masquer l’instantané d’entrée" : "voir l’instantané d’entrée"}
                      </button>
                      {expanded === a.id && (
                        <pre
                          className="mono"
                          style={{
                            marginTop: 6,
                            padding: 8,
                            background: "var(--raised)",
                            border: "1px solid var(--rule)",
                            fontSize: 11,
                            overflow: "auto",
                            maxHeight: 180,
                          }}
                        >
                          {JSON.stringify(snapshot, null, 2)}
                        </pre>
                      )}
                    </>
                  )}
                </div>

                <div style={{ width: 220, flexShrink: 0 }}>
                  <textarea
                    className="input"
                    style={{ minHeight: 52, fontSize: 11 }}
                    placeholder="Note (facultative)…"
                    aria-label={`Note pour l’approbation de ${a.workflow_name ?? `workflow #${a.workflow_id}`}`}
                    value={notes[a.id] ?? ""}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                  />
                  <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                    <button
                      className="btn sm primary"
                      style={{ flex: 1 }}
                      disabled={respond.isPending}
                      onClick={() =>
                        respond.mutate({
                          id: a.id,
                          decision: "approved",
                          note: notes[a.id]?.trim() || undefined,
                        })
                      }
                    >
                      {sending === "approved" ? "…" : "Approuver"}
                    </button>
                    <button
                      className="btn sm danger"
                      style={{ flex: 1 }}
                      disabled={respond.isPending}
                      onClick={() =>
                        respond.mutate({
                          id: a.id,
                          decision: "rejected",
                          note: notes[a.id]?.trim() || undefined,
                        })
                      }
                    >
                      {sending === "rejected" ? "…" : "Rejeter"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
        Historique
        {meta && meta.total > 0 && (
          <span style={{ color: "var(--faint)", fontWeight: 400, fontSize: 12, marginLeft: 6 }}>({meta.total})</span>
        )}
      </h2>

      {history.isError ? (
        <ErrorCard message={`Historique illisible : ${history.error?.message ?? "erreur inconnue"}`} />
      ) : (
        <div className="card">
          {history.isLoading && <Empty>Chargement…</Empty>}
          {!history.isLoading && historyRows.length === 0 && (
            <Empty>Aucune demande pour l’instant. Les décisions prises s’archivent ici.</Empty>
          )}
          {historyRows.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Workflow</th>
                  <th>Étape</th>
                  <th>Statut</th>
                  <th>Note</th>
                  <th>Répondu</th>
                  <th>Demandée</th>
                </tr>
              </thead>
              <tbody>
                {historyRows.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link to={`/workflows/${a.workflow_id}`}>
                        {a.workflow_name ?? `workflow #${a.workflow_id}`}
                      </Link>
                    </td>
                    <td>{a.step_label ?? "Approbation"}</td>
                    <td>
                      <span className={`pill ${approvalInk(a.status)}`}>{approvalLabel(a.status)}</span>
                    </td>
                    <td style={{ color: "var(--muted)" }}>{a.note || "—"}</td>
                    <td style={{ color: "var(--faint)" }}>
                      {a.responded_at
                        ? `${fmtDate(a.responded_at)}${a.responded_by ? ` · ${a.responded_by}` : ""}`
                        : "—"}
                    </td>
                    <td style={{ color: "var(--faint)" }}>{fmtRelative(a.requested_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {meta && meta.last_page > 1 && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "8px 10px",
                borderTop: "1px solid var(--rule)",
              }}
            >
              <span className="eyebrow">
                page {meta.current_page} / {meta.last_page}
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  className="btn sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ← précédent
                </button>
                <button
                  className="btn sm"
                  disabled={page >= meta.last_page}
                  onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
                >
                  suivant →
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
