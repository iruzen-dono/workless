import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { analyticsApi } from "../lib/api";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDuration } from "../lib/format";

const WINDOWS = [7, 14, 30];

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card" style={{ padding: "10px 12px", minWidth: 0 }}>
      <div className="eyebrow">{label}</div>
      <div style={{ fontFamily: "var(--mono)", fontSize: 20, marginTop: 2, lineHeight: 1.2 }}>{value}</div>
      {hint && <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 2 }}>{hint}</div>}
    </div>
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
          <div style={{ display: "flex", gap: 4 }}>
            {WINDOWS.map((value) => (
              <button
                key={value}
                type="button"
                className={value === days ? "btn sm primary" : "btn sm"}
                aria-pressed={value === days}
                onClick={() => setDays(value)}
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
        <ErrorCard message={`Statistiques illisibles : ${(summary.error as Error).message}`} />
      )}

      {summary.isLoading && (
        <div className="card">
          <Empty>Chargement…</Empty>
        </div>
      )}

      {data && totals && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
              gap: 10,
              marginBottom: 18,
            }}
          >
            <Tile
              label="Exécutions"
              value={String(totals.executions)}
              hint={`${totals.running} en cours`}
            />
            <Tile
              label="Taux de succès"
              value={totals.success_rate === null ? "—" : `${totals.success_rate} %`}
              hint={`${totals.succeeded} réussie${plural(totals.succeeded)}`}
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
            />
          </div>

          <div className="card" style={{ padding: "12px 14px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: 12,
                marginBottom: 10,
              }}
            >
              <h2 style={{ fontSize: 14, fontWeight: 600 }}>Exécutions par jour</h2>
              <div style={{ display: "flex", gap: 12, fontSize: 11, color: "var(--faint)" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <span
                    style={{ width: 8, height: 8, background: "var(--ok)", display: "inline-block" }}
                  />
                  réussies
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      background: "var(--brick)",
                      display: "inline-block",
                    }}
                  />
                  échouées
                </span>
                {hasOther && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        background: "var(--rule-strong)",
                        display: "inline-block",
                      }}
                    />
                    autres
                  </span>
                )}
              </div>
            </div>

            {totals.executions === 0 ? (
              <Empty>Aucune exécution sur les {days} derniers jours.</Empty>
            ) : (
              <>
                <div
                  role="img"
                  aria-label={`Exécutions par jour sur ${days} jours`}
                  style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 150 }}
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
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: "100%",
                          display: "flex",
                          alignItems: "flex-end",
                          justifyContent: "center",
                        }}
                      >
                        {point.total > 0 && (
                          <div
                            style={{
                              width: "100%",
                              maxWidth: 26,
                              height: `${(point.total / maxTotal) * 100}%`,
                              display: "flex",
                              flexDirection: "column",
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
                <div style={{ display: "flex", gap: 3, marginTop: 4 }}>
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
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: "1px solid var(--rule)",
                }}
              >
                <span className="eyebrow">Par statut</span>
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

          <h2 style={{ fontSize: 14, fontWeight: 600, marginTop: 18, marginBottom: 6 }}>
            Workflows les plus exécutés
          </h2>
          <div className="card">
            {data.workflows.length === 0 ? (
              <Empty>Pas encore de données.</Empty>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Workflow</th>
                    <th>Exécutions</th>
                    <th>Succès</th>
                    <th>Durée moyenne</th>
                  </tr>
                </thead>
                <tbody>
                  {data.workflows.map((workflow) => (
                    <tr key={workflow.id}>
                      <td>
                        <Link to={`/workflows/${workflow.id}`}>{workflow.name}</Link>
                      </td>
                      <td className="mono">{workflow.executions}</td>
                      <td className="mono">
                        {workflow.success_rate === null ? "—" : `${workflow.success_rate} %`}
                      </td>
                      <td className="mono">{fmtDuration(workflow.avg_duration_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
