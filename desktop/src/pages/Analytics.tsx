import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { analyticsApi } from "../lib/api";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDuration } from "../lib/format";

const WINDOWS = [7, 14, 30];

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
  meter?: { ratio: number; ink: string };
}) {
  const dotColor =
    dot === "ok"
      ? "var(--ok)"
      : dot === "brick"
        ? "var(--brick)"
        : dot === "signal"
          ? "var(--signal)"
          : "var(--idle)";
  const clamped = meter ? Math.max(0, Math.min(1, meter.ratio)) : 0;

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
            height: 3,
            marginTop: 9,
            background: "var(--rule)",
            borderRadius: "var(--r-pill)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${clamped * 100}%`,
              background: meter.ink,
              borderRadius: "var(--r-pill)",
              transition: "width var(--med) var(--ease)",
            }}
          />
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
      }}
    >
      <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{children}</h2>
      {aside}
    </div>
  );
}

function LegendDot({ ink, label }: { ink: string; label: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        fontSize: 11,
        color: "var(--faint)",
      }}
    >
      <span style={{ width: 8, height: 8, background: ink, display: "inline-block" }} />
      {label}
    </span>
  );
}

function shortDay(date: string): string {
  const parts = date.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : date;
}

function plural(n: number): string {
  return n === 1 ? "" : "s";
}

export default function Analytics() {
  const [days, setDays] = useState(14);
  const [hoverDay, setHoverDay] = useState<string | null>(null);

  const summary = useQuery({
    queryKey: ["analytics", days],
    queryFn: () => analyticsApi.summary(days),
    refetchInterval: 30_000,
  });

  const data = summary.data?.data;
  const totals = data?.totals;
  const daily = data?.daily ?? [];
  const byStatus = Object.entries(data?.by_status ?? {});
  const maxTotal = Math.max(1, ...daily.map((point) => point.total));
  const hasOther = daily.some((point) => point.total - point.succeeded - point.failed > 0);
  const labelEvery = Math.max(1, Math.ceil(daily.length / 10));

  return (
    <div>
      <PageHeader
        eyebrow="03 — exploitation"
        title="Analytics"
        actions={
          <div
            style={{
              display: "inline-flex",
              gap: 2,
              padding: 2,
              background: "var(--raised)",
              border: "1px solid var(--rule)",
              borderRadius: "var(--r-sm)",
            }}
          >
            {WINDOWS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === days}
                onClick={() => setDays(value)}
                style={{
                  height: 26,
                  padding: "0 11px",
                  border: 0,
                  borderRadius: "var(--r-xs)",
                  background: value === days ? "var(--paper)" : "transparent",
                  color: value === days ? "var(--ground)" : "var(--muted)",
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  cursor: "pointer",
                  transition: "background var(--fast) var(--ease), color var(--fast) var(--ease)",
                }}
              >
                {value} j
              </button>
            ))}
          </div>
        }
      >
        Exécutions réelles du workspace sur {days} jours — rien n&apos;est estimé.
      </PageHeader>

      {summary.isError && (
        <div style={{ marginBottom: 14 }}>
          <ErrorCard
            message={`Statistiques illisibles : ${summary.error?.message ?? "erreur inconnue"}`}
          />
        </div>
      )}

      {summary.isLoading && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
              gap: 12,
              marginBottom: 18,
            }}
          >
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="skeleton" style={{ height: 96 }} />
            ))}
          </div>
          <div className="skeleton" style={{ height: 244, marginBottom: 18 }} />
          <div className="skeleton" style={{ height: 140 }} />
        </>
      )}

      {data && totals && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
              gap: 12,
              marginBottom: 20,
            }}
          >
            <Tile
              label="Exécutions"
              value={String(totals.executions)}
              hint={`${totals.running} en cours`}
              dot={totals.running > 0 ? "signal" : "idle"}
            />
            <Tile
              label="Taux de succès"
              value={totals.success_rate === null ? "—" : `${totals.success_rate} %`}
              hint={`${totals.succeeded} réussie${plural(totals.succeeded)}`}
              meter={
                totals.success_rate === null
                  ? undefined
                  : { ratio: totals.success_rate / 100, ink: "var(--ok)" }
              }
            />
            <Tile
              label="Durée moyenne"
              value={fmtDuration(totals.avg_duration_ms)}
              hint={`médiane ${fmtDuration(totals.median_duration_ms)}`}
            />
            <Tile
              label="Échecs"
              value={String(totals.failed)}
              hint={`${totals.active_workflows}/${totals.workflows} workflows actifs`}
              dot={totals.failed > 0 ? "brick" : "idle"}
              meter={
                totals.executions > 0
                  ? { ratio: totals.failed / totals.executions, ink: "var(--brick)" }
                  : undefined
              }
            />
          </div>

          <div className="card" style={{ padding: "14px 16px 12px", marginBottom: 22 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: 12,
                marginBottom: 14,
                flexWrap: "wrap",
              }}
            >
              <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>
                Exécutions par jour
              </h2>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <LegendDot ink="var(--ok)" label="réussies" />
                <LegendDot ink="var(--brick)" label="échouées" />
                {hasOther && <LegendDot ink="var(--rule-strong)" label="autres" />}
              </div>
            </div>

            {totals.executions === 0 ? (
              <Empty>Aucune exécution sur les {days} derniers jours.</Empty>
            ) : (
              <>
                <div style={{ position: "relative", height: 168 }}>
                  {[0, 25, 50, 75, 100].map((pct) => (
                    <div
                      key={pct}
                      aria-hidden
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: `${pct}%`,
                        height: 1,
                        background: pct === 0 ? "var(--rule-strong)" : "var(--rule)",
                      }}
                    />
                  ))}
                  <div
                    role="img"
                    aria-label={`Exécutions par jour sur ${days} jours`}
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "flex",
                      alignItems: "flex-end",
                      gap: 3,
                    }}
                  >
                    {daily.map((point) => {
                      const other = Math.max(0, point.total - point.succeeded - point.failed);
                      const title =
                        `${shortDay(point.date)} — ${point.total} exécution${plural(point.total)} : ` +
                        `${point.succeeded} réussie${plural(point.succeeded)}, ` +
                        `${point.failed} échouée${plural(point.failed)}` +
                        `${other > 0 ? `, ${other} autre${plural(other)}` : ""}`;

                      return (
                        <div
                          key={point.date}
                          title={title}
                          onMouseEnter={() => setHoverDay(point.date)}
                          onMouseLeave={() =>
                            setHoverDay((current) => (current === point.date ? null : current))
                          }
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: "100%",
                            display: "flex",
                            alignItems: "flex-end",
                            justifyContent: "center",
                            background: hoverDay === point.date ? "var(--raised)" : "transparent",
                            borderRadius: "var(--r-xs)",
                            transition: "background var(--fast) var(--ease)",
                          }}
                        >
                          {point.total > 0 && (
                            <div
                              style={{
                                width: "100%",
                                maxWidth: 24,
                                height: `${(point.total / maxTotal) * 100}%`,
                                display: "flex",
                                flexDirection: "column",
                                overflow: "hidden",
                                borderRadius: "var(--r-xs) var(--r-xs) 0 0",
                              }}
                            >
                              {other > 0 && (
                                <div
                                  style={{
                                    flexGrow: other,
                                    flexBasis: 0,
                                    background: "var(--rule-strong)",
                                  }}
                                />
                              )}
                              {point.failed > 0 && (
                                <div
                                  style={{
                                    flexGrow: point.failed,
                                    flexBasis: 0,
                                    background: "var(--brick)",
                                  }}
                                />
                              )}
                              {point.succeeded > 0 && (
                                <div
                                  style={{
                                    flexGrow: point.succeeded,
                                    flexBasis: 0,
                                    background: "var(--ok)",
                                  }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 3, marginTop: 6 }}>
                  {daily.map((point, index) => (
                    <div
                      key={point.date}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        textAlign: "center",
                        fontFamily: "var(--mono)",
                        fontSize: 9,
                        color: "var(--faint)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                      }}
                    >
                      {index % labelEvery === 0 || index === daily.length - 1
                        ? shortDay(point.date)
                        : "\u00A0"}
                    </div>
                  ))}
                </div>
              </>
            )}

            {byStatus.length > 0 && (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 10,
                  alignItems: "center",
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: "1px solid var(--rule)",
                }}
              >
                <span className="eyebrow">par statut</span>
                {byStatus.map(([status, count]) => (
                  <span key={status} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <StatusPill status={status} />
                    <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                      {count}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          <SectionTitle
            aside={
              <span className="eyebrow">
                {data.workflows.length} workflow{data.workflows.length > 1 ? "s" : ""}
              </span>
            }
          >
            Workflows les plus exécutés
          </SectionTitle>
          <div className="card">
            {data.workflows.length === 0 ? (
              <Empty>Pas encore de données.</Empty>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 36 }}>#</th>
                      <th>Workflow</th>
                      <th>Exécutions</th>
                      <th>Succès</th>
                      <th>Durée moyenne</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workflows.map((workflow, index) => (
                      <tr key={workflow.id}>
                        <td className="mono" style={{ color: "var(--faint)", fontSize: 11 }}>
                          {String(index + 1).padStart(2, "0")}
                        </td>
                        <td>
                          <Link to={`/workflows/${workflow.id}`}>{workflow.name}</Link>
                        </td>
                        <td className="mono">{workflow.executions}</td>
                        <td>
                          {workflow.success_rate === null ? (
                            <span style={{ color: "var(--faint)" }}>—</span>
                          ) : (
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div
                                style={{
                                  width: 56,
                                  height: 3,
                                  background: "var(--rule)",
                                  borderRadius: "var(--r-pill)",
                                  overflow: "hidden",
                                }}
                              >
                                <div
                                  style={{
                                    height: "100%",
                                    width: `${Math.max(0, Math.min(100, workflow.success_rate))}%`,
                                    background: "var(--ok)",
                                    borderRadius: "var(--r-pill)",
                                  }}
                                />
                              </div>
                              <span className="mono" style={{ fontSize: 11.5 }}>
                                {workflow.success_rate} %
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="mono">{fmtDuration(workflow.avg_duration_ms)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
