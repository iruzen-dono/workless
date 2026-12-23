import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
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

/** The 2px rule on the left edge of a history row: the decision, read down the column. */
function approvalRule(status: Approval["status"]): string {
  if (status === "expired" || status === "cancelled") return "var(--rule-strong)";
  return `var(--${approvalInk(status)})`;
}

function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 10,
      }}
    >
      <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{children}</h2>
      {aside}
    </div>
  );
}

function SkeletonLines({ count = 3 }: { count?: number }) {
  return (
    <div style={{ padding: "16px 16px 6px", display: "flex", flexDirection: "column", gap: 10 }}>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="skeleton"
          style={{ height: 12, width: index % 2 === 0 ? "64%" : "42%" }}
        />
      ))}
    </div>
  );
}

function Pagination({
  page,
  lastPage,
  onChange,
}: {
  page: number;
  lastPage: number;
  onChange: (page: number) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "9px 14px",
        borderTop: "1px solid var(--rule)",
      }}
    >
      <span className="eyebrow">
        page {page} / {lastPage}
      </span>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          className="btn sm"
          disabled={page <= 1}
          onClick={() => onChange(Math.max(1, page - 1))}
        >
          <ChevronLeft size={12} />
          précédent
        </button>
        <button
          className="btn sm"
          disabled={page >= lastPage}
          onClick={() => onChange(Math.min(lastPage, page + 1))}
        >
          suivant
          <ChevronRight size={12} />
        </button>
      </div>
    </div>
  );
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
  const refreshing = pending.isFetching || history.isFetching;

  return (
    <div>
      <PageHeader
        eyebrow="02 — moteur"
        title="Approbations"
        actions={
          <button
            className="btn sm"
            disabled={refreshing}
            onClick={() => {
              void pending.refetch();
              void history.refetch();
            }}
          >
            <RefreshCw
              size={12}
              style={{ animation: refreshing ? "spin 0.75s linear infinite" : undefined }}
            />
            {refreshing ? "Actualisation…" : "Actualiser"}
          </button>
        }
      >
        Les runs qui attendent une décision humaine avant de continuer.
      </PageHeader>

      {respond.isError && (
        <div style={{ marginBottom: 14 }}>
          <ErrorCard
            message={respond.error?.message ?? "La décision n’a pas pu être enregistrée."}
          />
        </div>
      )}

      <section style={{ marginBottom: 26 }}>
        <SectionTitle
          aside={
            pendingRows.length > 0 ? (
              <span className="pill ochre">{pendingRows.length} en attente</span>
            ) : (
              <span className="eyebrow">à jour</span>
            )
          }
        >
          En attente
        </SectionTitle>

        {pending.isError ? (
          <ErrorCard
            message={`Demandes en attente illisibles : ${pending.error?.message ?? "erreur inconnue"}`}
          />
        ) : pending.isLoading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {[0, 1, 2].map((index) => (
              <div key={index} className="card" style={{ padding: 16 }}>
                <div className="skeleton" style={{ height: 12, width: "34%" }} />
                <div className="skeleton" style={{ height: 11, width: "62%", marginTop: 10 }} />
                <div className="skeleton" style={{ height: 11, width: "48%", marginTop: 8 }} />
              </div>
            ))}
          </div>
        ) : pendingRows.length === 0 ? (
          <div className="card">
            <Empty>Aucune demande en attente. Tout est traité.</Empty>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {pendingRows.map((a) => {
              const busy = respond.isPending && respond.variables?.id === a.id;
              const sending = busy ? respond.variables?.decision : undefined;
              const snapshot = a.input_snapshot;
              const hasSnapshot =
                snapshot !== undefined && snapshot !== null && Object.keys(snapshot).length > 0;

              return (
                <article
                  key={a.id}
                  className="card"
                  style={{
                    padding: "14px 16px 14px 14px",
                    borderLeft: "2px solid var(--ochre)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      gap: 18,
                      alignItems: "flex-start",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <strong style={{ fontSize: 13.5, fontWeight: 600 }}>
                          {a.step_label ?? "Approbation"}
                        </strong>
                        <span
                          className="eyebrow"
                          style={{ textTransform: "none", letterSpacing: 0 }}
                        >
                          dans
                        </span>
                        <Link to={`/workflows/${a.workflow_id}`} style={{ fontSize: 12.5 }}>
                          {a.workflow_name ?? `workflow #${a.workflow_id}`}
                        </Link>
                        <span className="eyebrow" style={{ marginLeft: "auto" }}>
                          {fmtRelative(a.requested_at)}
                        </span>
                      </div>

                      <p
                        style={{
                          color: "var(--muted)",
                          fontSize: 12.5,
                          marginTop: 6,
                          lineHeight: 1.55,
                        }}
                      >
                        {a.message ?? "—"}
                      </p>

                      <div
                        className="mono"
                        style={{ color: "var(--faint)", fontSize: 10.5, marginTop: 8 }}
                      >
                        demandée le {fmtDate(a.requested_at)}
                        {a.expires_at ? ` · expire le ${fmtDate(a.expires_at)}` : ""}
                      </div>

                      {hasSnapshot && (
                        <div style={{ marginTop: 8 }}>
                          <button
                            className="linkish"
                            style={{ fontSize: 11.5 }}
                            onClick={() =>
                              setExpanded((current) => (current === a.id ? null : a.id))
                            }
                          >
                            {expanded === a.id
                              ? "▾ masquer l’instantané d’entrée"
                              : "▸ voir l’instantané d’entrée"}
                          </button>
                          {expanded === a.id && (
                            <pre
                              className="mono"
                              style={{
                                margin: "8px 0 0",
                                padding: "10px 12px",
                                background: "var(--raised)",
                                border: "1px solid var(--rule)",
                                borderRadius: "var(--r-sm)",
                                fontSize: 11,
                                lineHeight: 1.55,
                                overflow: "auto",
                                maxHeight: 200,
                                color: "var(--paper)",
                              }}
                            >
                              {JSON.stringify(snapshot, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>

                    <div style={{ width: 248, flexShrink: 0 }}>
                      <label
                        className="eyebrow"
                        htmlFor={`approval-note-${a.id}`}
                        style={{ display: "block", marginBottom: 5 }}
                      >
                        note
                      </label>
                      <textarea
                        id={`approval-note-${a.id}`}
                        className="input"
                        style={{ minHeight: 58, fontSize: 11.5 }}
                        placeholder="Note facultative…"
                        value={notes[a.id] ?? ""}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [a.id]: e.target.value }))
                        }
                        disabled={busy}
                      />
                      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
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
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <SectionTitle
          aside={
            meta && meta.total > 0 ? (
              <span className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>
                {meta.total} décision{meta.total > 1 ? "s" : ""}
              </span>
            ) : undefined
          }
        >
          Historique
        </SectionTitle>

        {history.isError ? (
          <ErrorCard
            message={`Historique illisible : ${history.error?.message ?? "erreur inconnue"}`}
          />
        ) : (
          <div className="card">
            {history.isLoading ? (
              <SkeletonLines count={4} />
            ) : historyRows.length === 0 ? (
              <Empty>
                Aucune demande pour l’instant. Les décisions prises s’archivent ici.
              </Empty>
            ) : (
              <div style={{ overflowX: "auto" }}>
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
                        <td style={{ borderLeft: `2px solid ${approvalRule(a.status)}` }}>
                          <Link to={`/workflows/${a.workflow_id}`}>
                            {a.workflow_name ?? `workflow #${a.workflow_id}`}
                          </Link>
                        </td>
                        <td>{a.step_label ?? "Approbation"}</td>
                        <td>
                          <span className={`pill ${approvalInk(a.status)}`}>
                            {approvalLabel(a.status)}
                          </span>
                        </td>
                        <td style={{ color: "var(--muted)", maxWidth: 260 }}>{a.note || "—"}</td>
                        <td style={{ color: "var(--faint)" }}>
                          {a.responded_at ? (
                            <>
                              <div className="mono" style={{ fontSize: 10.5 }}>
                                {fmtDate(a.responded_at)}
                              </div>
                              {a.responded_by && (
                                <div style={{ fontSize: 11 }}>{a.responded_by}</div>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td style={{ color: "var(--faint)", whiteSpace: "nowrap" }}>
                          {fmtRelative(a.requested_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {meta && meta.last_page > 1 && (
              <Pagination page={meta.current_page} lastPage={meta.last_page} onChange={setPage} />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
