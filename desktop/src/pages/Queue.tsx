import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queueApi, type QueueStats } from "../lib/api";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtDate, fmtRelative } from "../lib/format";

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card" style={{ padding: "10px 12px", minWidth: 0 }}>
      <div className="eyebrow">{label}</div>
      <div style={{ fontFamily: "var(--mono)", fontSize: 20, marginTop: 2, lineHeight: 1.2 }}>{value}</div>
      {hint && <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

type QueueKey = "high" | "default" | "low";

const QUEUES: { key: QueueKey; label: string; ink: string }[] = [
  { key: "high", label: "haute", ink: "var(--brick)" },
  { key: "default", label: "défaut", ink: "var(--ochre)" },
  { key: "low", label: "basse", ink: "var(--ok)" },
];

function queueInk(queue: string): "brick" | "ochre" | "ok" | "idle" {
  if (queue === "high") return "brick";
  if (queue === "default") return "ochre";
  if (queue === "low") return "ok";
  return "idle";
}

function QueueCard({
  label,
  ink,
  data,
}: {
  label: string;
  ink: string;
  data: { pending: number; delayed: number; reserved: number; total: number };
}) {
  const max = Math.max(data.pending, data.delayed, data.reserved, 1);
  const rows: { label: string; value: number }[] = [
    { label: "en attente", value: data.pending },
    { label: "réservés", value: data.reserved },
    { label: "différés", value: data.delayed },
  ];

  return (
    <div className="card" style={{ padding: "10px 12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <span className="eyebrow" style={{ color: ink }}>
          {label}
        </span>
        <span className="mono" style={{ fontSize: 12 }}>
          {data.total} total
        </span>
      </div>
      {rows.map((row) => (
        <div key={row.label} style={{ marginBottom: 5 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
            <span style={{ color: "var(--muted)" }}>{row.label}</span>
            <span className="mono">{row.value}</span>
          </div>
          <div style={{ height: 3, background: "var(--rule)", marginTop: 2 }}>
            <div
              style={{
                height: "100%",
                width: `${Math.round((row.value / max) * 100)}%`,
                background: ink,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Queue() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);

  const stats = useQuery({
    queryKey: ["queue", "stats"],
    queryFn: () => queueApi.stats(),
    refetchInterval: 10_000,
  });

  const failed = useQuery({
    queryKey: ["queue", "failed", page],
    queryFn: () => queueApi.failed(page, 10),
    placeholderData: (previous) => previous,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["queue"] });
  };

  const retry = useMutation({
    mutationFn: (id: number) => queueApi.retry(id),
    onSuccess: invalidate,
  });

  const forget = useMutation({
    mutationFn: (id: number) => queueApi.forget(id),
    onSuccess: () => {
      if ((failed.data?.data.length ?? 0) <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
      invalidate();
    },
  });

  const retryAll = useMutation({
    mutationFn: () => queueApi.retryAll(),
    onSuccess: invalidate,
  });

  const forgetAll = useMutation({
    mutationFn: () => queueApi.forgetAll(),
    onSuccess: invalidate,
  });

  const s: QueueStats | undefined = stats.data?.data;
  const jobs = failed.data?.data ?? [];
  const meta = failed.data?.meta;
  const mutationError = retry.error ?? forget.error ?? retryAll.error ?? forgetAll.error;
  const anyPending = retry.isPending || forget.isPending || retryAll.isPending || forgetAll.isPending;

  const reserved = s ? s.queues.high.reserved + s.queues.default.reserved + s.queues.low.reserved : 0;
  const delayed = s ? s.queues.high.delayed + s.queues.default.delayed + s.queues.low.delayed : 0;

  return (
    <div>
      <PageHeader
        eyebrow="03 — exploitation"
        title="Queue"
        actions={
          <button
            className="btn sm"
            disabled={stats.isFetching || failed.isFetching}
            onClick={() => {
              void stats.refetch();
              void failed.refetch();
            }}
          >
            {stats.isFetching || failed.isFetching ? "Actualisation…" : "Actualiser"}
          </button>
        }
      >
        Ce que les workers ont en main, et ce qui attend derrière.
      </PageHeader>

      {stats.isError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={`Statistiques de file illisibles : ${stats.error?.message ?? "erreur inconnue"}`} />
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, marginBottom: 18 }}>
        <Tile
          label="En file"
          value={s ? `${s.total_queued}` : "—"}
          hint={stats.isLoading ? "…" : "high + default + low"}
        />
        <Tile
          label="Réservés"
          value={s ? `${reserved}` : "—"}
          hint="pris par un worker"
        />
        <Tile
          label="Différés"
          value={s ? `${delayed}` : "—"}
          hint="retry ou délai"
        />
        <Tile
          label="Jobs en échec"
          value={s ? `${s.failed_jobs}${s.failed_truncated ? "+" : ""}` : "—"}
          hint={stats.isLoading ? "…" : "failed_jobs"}
        />
      </div>

      <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Files par priorité</h2>
      {stats.isLoading && !s ? (
        <div className="card" style={{ marginBottom: 20 }}>
          <Empty>Chargement…</Empty>
        </div>
      ) : s ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: 10,
            marginBottom: 20,
          }}
        >
          {QUEUES.map((q) => (
            <QueueCard key={q.key} label={q.label} ink={q.ink} data={s.queues[q.key]} />
          ))}
        </div>
      ) : (
        <div className="card" style={{ marginBottom: 20 }}>
          <Empty>Statistiques indisponibles.</Empty>
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 6,
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ fontSize: 14, fontWeight: 600 }}>
          Jobs en échec
          {meta && (
            <span style={{ color: "var(--faint)", fontWeight: 400, fontSize: 12, marginLeft: 6 }}>
              ({meta.total})
            </span>
          )}
        </h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            className="btn sm"
            disabled={anyPending || jobs.length === 0}
            onClick={() => retryAll.mutate()}
          >
            Tout relancer
          </button>
          <button
            className="btn sm danger"
            disabled={anyPending || jobs.length === 0}
            onClick={() => {
              if (window.confirm("Oublier tous les jobs en échec de ce workspace ?")) {
                forgetAll.mutate();
              }
            }}
          >
            Tout oublier
          </button>
        </div>
      </div>

      {mutationError && (
        <div style={{ marginBottom: 10 }}>
          <ErrorCard message={mutationError.message} />
        </div>
      )}

      <div className="card">
        {failed.isError ? (
          <div style={{ padding: 10 }}>
            <ErrorCard message={`Jobs en échec illisibles : ${failed.error?.message ?? "erreur inconnue"}`} />
          </div>
        ) : (
          <>
            {meta?.truncated && (
              <div
                style={{
                  padding: "8px 10px",
                  color: "var(--ochre)",
                  borderBottom: "1px solid var(--rule)",
                  fontSize: 12,
                }}
              >
                Vue partielle : le backlog dépasse la fenêtre lue en une requête — seuls les échecs les plus
                récents sont listés.
              </div>
            )}

            {failed.isLoading && <Empty>Chargement…</Empty>}

            {!failed.isLoading && jobs.length === 0 && (
              <Empty>Aucun job en échec. La file est saine.</Empty>
            )}

            {jobs.length > 0 && (
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>File</th>
                    <th>Payload</th>
                    <th>Échec le</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job) => {
                    const raw = JSON.stringify(job.payload);
                    return (
                      <tr key={job.id}>
                        <td className="mono">#{job.id}</td>
                        <td>
                          <span className={`pill ${queueInk(job.queue)}`}>{job.queue}</span>
                        </td>
                        <td style={{ maxWidth: 340 }}>
                          <div
                            className="mono"
                            title={raw}
                            style={{
                              fontSize: 11,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {raw.length > 90 ? `${raw.slice(0, 90)}…` : raw}
                          </div>
                          {job.error_message && (
                            <div
                              title={job.error_message}
                              style={{
                                color: "var(--brick)",
                                fontSize: 11,
                                marginTop: 2,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {job.error_message}
                            </div>
                          )}
                        </td>
                        <td style={{ color: "var(--faint)", whiteSpace: "nowrap" }}>
                          {fmtDate(job.failed_at)}
                          <div style={{ fontSize: 11 }}>{fmtRelative(job.failed_at)}</div>
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <button
                            className="btn sm"
                            disabled={anyPending}
                            onClick={() => retry.mutate(job.id)}
                          >
                            Relancer
                          </button>{" "}
                          <button
                            className="btn sm danger"
                            disabled={anyPending}
                            onClick={() => {
                              if (window.confirm(`Oublier le job #${job.id} ?`)) {
                                forget.mutate(job.id);
                              }
                            }}
                          >
                            Oublier
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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
          </>
        )}
      </div>
    </div>
  );
}
