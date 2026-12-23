import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Ellipsis, RefreshCw } from "lucide-react";
import { queueApi, type QueueStats } from "../lib/api";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtDate, fmtRelative } from "../lib/format";

function Tile({
  label,
  value,
  hint,
  dot,
  meter,
}: {
  label: string;
  value: string;
  hint?: string;
  dot?: "ok" | "brick" | "idle" | "signal";
  meter?: { value: number; ink: string }[];
}) {
  const dotColor =
    dot === "ok"
      ? "var(--ok)"
      : dot === "brick"
        ? "var(--brick)"
        : dot === "signal"
          ? "var(--signal)"
          : "var(--idle)";
  const parts = (meter ?? []).filter((part) => part.value > 0);
  const sum = parts.reduce((acc, part) => acc + part.value, 0);

  return (
    <div className="card" style={{ padding: "14px 16px 13px", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span className="eyebrow">{label}</span>
        {dot && (
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "var(--r-pill)",
              background: dotColor,
              boxShadow: dot === "signal" ? "0 0 0 3px var(--signal-soft)" : undefined,
              animation: dot === "signal" ? "skeletonPulse 2.4s ease-in-out infinite" : undefined,
            }}
          />
        )}
      </div>
      <div
        style={{
          fontFamily: "var(--mono)",
          fontSize: 25,
          letterSpacing: "-0.03em",
          marginTop: 7,
          lineHeight: 1.15,
          color: "var(--paper)",
        }}
      >
        {value}
      </div>
      {hint && <div style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 3 }}>{hint}</div>}
      {meter && (
        <div
          style={{
            display: "flex",
            height: 3,
            marginTop: 9,
            background: "var(--rule)",
            borderRadius: "var(--r-pill)",
            overflow: "hidden",
          }}
        >
          {sum > 0 &&
            parts.map((part, index) => (
              <div
                key={index}
                style={{ flexGrow: part.value, flexBasis: 0, background: part.ink }}
              />
            ))}
        </div>
      )}
    </div>
  );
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
        flexWrap: "wrap",
      }}
    >
      <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{children}</h2>
      {aside}
    </div>
  );
}

function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div style={{ padding: "16px 16px 6px", display: "flex", flexDirection: "column", gap: 10 }}>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="skeleton"
          style={{ height: 12, width: index % 2 === 0 ? "68%" : "46%" }}
        />
      ))}
    </div>
  );
}

interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

function ActionMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [pos]);

  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        className="btn sm ghost"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={pos !== null}
        onClick={(event) => {
          if (pos) {
            setPos(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setPos({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) });
        }}
        style={{ width: 28, padding: 0 }}
      >
        <Ellipsis size={14} />
      </button>
      {pos && (
        <>
          <div
            onClick={() => setPos(null)}
            style={{ position: "fixed", inset: 0, zIndex: 40 }}
          />
          <div
            role="menu"
            className="card-raised anim-pop"
            style={{
              position: "fixed",
              top: pos.top,
              right: pos.right,
              zIndex: 50,
              minWidth: 150,
              padding: 4,
              display: "flex",
              flexDirection: "column",
              gap: 1,
            }}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="btn ghost sm"
                disabled={item.disabled}
                onClick={() => {
                  setPos(null);
                  item.onSelect();
                }}
                style={{
                  justifyContent: "flex-start",
                  width: "100%",
                  color: item.danger ? "var(--brick)" : "var(--paper)",
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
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
    <div className="card" style={{ padding: "14px 16px 13px", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span className="eyebrow" style={{ color: ink }}>
          priorité {label}
        </span>
        <span className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>
          {data.total} total
        </span>
      </div>
      <div
        style={{
          fontFamily: "var(--mono)",
          fontSize: 25,
          letterSpacing: "-0.03em",
          marginTop: 7,
          lineHeight: 1.15,
        }}
      >
        {data.total}
      </div>
      <div style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 2, marginBottom: 11 }}>
        jobs dans cette file
      </div>
      {rows.map((row, index) => (
        <div key={row.label} style={{ marginBottom: index === rows.length - 1 ? 0 : 8 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              fontSize: 11.5,
            }}
          >
            <span style={{ color: "var(--muted)" }}>{row.label}</span>
            <span className="mono" style={{ fontSize: 11.5 }}>
              {row.value}
            </span>
          </div>
          <div
            style={{
              height: 3,
              background: "var(--rule)",
              borderRadius: "var(--r-pill)",
              marginTop: 4,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${Math.round((row.value / max) * 100)}%`,
                background: ink,
                borderRadius: "var(--r-pill)",
                transition: "width var(--med) var(--ease)",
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
  const refreshing = stats.isFetching || failed.isFetching;

  const reserved = s ? s.queues.high.reserved + s.queues.default.reserved + s.queues.low.reserved : 0;
  const delayed = s ? s.queues.high.delayed + s.queues.default.delayed + s.queues.low.delayed : 0;
  const work = s ? s.total_queued + reserved + delayed : 0;
  const workersLabel = s
    ? `${s.active_workers} worker${s.active_workers > 1 ? "s" : ""} actif${s.active_workers > 1 ? "s" : ""}`
    : "";

  return (
    <div>
      <PageHeader
        eyebrow="03 — exploitation"
        title="Queue"
        actions={
          <button
            className="btn sm"
            disabled={refreshing}
            onClick={() => {
              void stats.refetch();
              void failed.refetch();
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
        Ce que les workers ont en main, et ce qui attend derrière.
      </PageHeader>

      {stats.isError && (
        <div style={{ marginBottom: 14 }}>
          <ErrorCard
            message={`Statistiques de file illisibles : ${stats.error?.message ?? "erreur inconnue"}`}
          />
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 12,
          marginBottom: 24,
        }}
      >
        <Tile
          label="En file"
          value={s ? `${s.total_queued}` : "—"}
          hint={stats.isLoading ? "…" : "high + default + low"}
          dot={s && s.total_queued > 0 ? "signal" : "idle"}
          meter={
            s
              ? [
                  { value: s.queues.high.pending, ink: "var(--brick)" },
                  { value: s.queues.default.pending, ink: "var(--ochre)" },
                  { value: s.queues.low.pending, ink: "var(--ok)" },
                ]
              : undefined
          }
        />
        <Tile
          label="Réservés"
          value={s ? `${reserved}` : "—"}
          hint="pris par un worker"
          meter={
            s
              ? [
                  { value: reserved, ink: "var(--signal)" },
                  { value: Math.max(0, work - reserved), ink: "var(--rule-strong)" },
                ]
              : undefined
          }
        />
        <Tile
          label="Différés"
          value={s ? `${delayed}` : "—"}
          hint="retry ou délai"
          meter={
            s
              ? [
                  { value: delayed, ink: "var(--ochre)" },
                  { value: Math.max(0, work - delayed), ink: "var(--rule-strong)" },
                ]
              : undefined
          }
        />
        <Tile
          label="Jobs en échec"
          value={s ? `${s.failed_jobs}${s.failed_truncated ? "+" : ""}` : "—"}
          hint={stats.isLoading ? "…" : workersLabel}
          dot={s && s.failed_jobs > 0 ? "brick" : "idle"}
          meter={
            s
              ? [
                  { value: s.failed_jobs, ink: "var(--brick)" },
                  { value: work, ink: "var(--rule-strong)" },
                ]
              : undefined
          }
        />
      </div>

      <section style={{ marginBottom: 26 }}>
        <SectionTitle aside={<span className="eyebrow">high · default · low</span>}>
          Files par priorité
        </SectionTitle>
        {stats.isLoading && !s ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: 12,
            }}
          >
            {[0, 1, 2].map((index) => (
              <div key={index} className="skeleton" style={{ height: 166 }} />
            ))}
          </div>
        ) : s ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: 12,
            }}
          >
            {QUEUES.map((q) => (
              <QueueCard key={q.key} label={q.label} ink={q.ink} data={s.queues[q.key]} />
            ))}
          </div>
        ) : (
          <div className="card">
            <Empty>Statistiques indisponibles.</Empty>
          </div>
        )}
      </section>

      <section>
        <SectionTitle
          aside={
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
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
          }
        >
          Jobs en échec
          {meta && (
            <span
              className="mono"
              style={{ color: "var(--faint)", fontWeight: 400, fontSize: 11, marginLeft: 8 }}
            >
              {meta.total}
            </span>
          )}
        </SectionTitle>

        {mutationError && (
          <div style={{ marginBottom: 12 }}>
            <ErrorCard message={mutationError.message} />
          </div>
        )}

        <div className="card">
          {failed.isError ? (
            <div style={{ padding: 12 }}>
              <ErrorCard
                message={`Jobs en échec illisibles : ${failed.error?.message ?? "erreur inconnue"}`}
              />
            </div>
          ) : (
            <>
              {meta?.truncated && (
                <div
                  style={{
                    padding: "9px 14px",
                    color: "var(--ochre)",
                    background: "var(--ochre-soft)",
                    borderBottom: "1px solid var(--rule)",
                    fontSize: 12,
                  }}
                >
                  Vue partielle : le backlog dépasse la fenêtre lue en une requête — seuls les
                  échecs les plus récents sont listés.
                </div>
              )}

              {failed.isLoading ? (
                <SkeletonRows count={4} />
              ) : jobs.length === 0 ? (
                <Empty>Aucun job en échec. La file est saine.</Empty>
              ) : (
                <div style={{ overflowX: "auto" }}>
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
                            <td
                              className="mono"
                              style={{ borderLeft: "2px solid var(--brick)" }}
                            >
                              #{job.id}
                            </td>
                            <td>
                              <span className={`pill ${queueInk(job.queue)}`}>{job.queue}</span>
                            </td>
                            <td style={{ maxWidth: 360 }}>
                              <div
                                className="mono"
                                title={raw}
                                style={{
                                  fontSize: 11,
                                  color: "var(--muted)",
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
                                    marginTop: 3,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {job.error_message}
                                </div>
                              )}
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <div className="mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>
                                {fmtDate(job.failed_at)}
                              </div>
                              <div style={{ fontSize: 11, color: "var(--faint)" }}>
                                {fmtRelative(job.failed_at)}
                              </div>
                            </td>
                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <div
                                style={{
                                  display: "inline-flex",
                                  gap: 4,
                                  alignItems: "center",
                                }}
                              >
                                <button
                                  className="btn sm"
                                  disabled={anyPending}
                                  onClick={() => retry.mutate(job.id)}
                                >
                                  Relancer
                                </button>
                                <ActionMenu
                                  label={`Autres actions pour le job #${job.id}`}
                                  items={[
                                    {
                                      label: "Oublier",
                                      danger: true,
                                      disabled: anyPending,
                                      onSelect: () => {
                                        if (window.confirm(`Oublier le job #${job.id} ?`)) {
                                          forget.mutate(job.id);
                                        }
                                      },
                                    },
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {meta && meta.last_page > 1 && (
                <Pagination page={meta.current_page} lastPage={meta.last_page} onChange={setPage} />
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
