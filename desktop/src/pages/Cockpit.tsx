import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { approvalsApi, executionsApi, workflowsApi } from "../lib/api";
import { fetchMetrics } from "../lib/metrics";
import { Empty, ErrorCard, StatusPill } from "../components/ui";
import { Reveal } from "../components/motion";
import { fmtDuration, fmtRelative, workflowStatusLabel } from "../lib/format";

function Tile({
  label,
  value,
  hint,
  dot,
}: {
  label: string;
  value: string;
  hint?: string;
  dot?: "ok" | "brick" | "idle";
}) {
  const dotColor = dot === "ok" ? "var(--ok)" : dot === "brick" ? "var(--brick)" : "var(--idle)";
  return (
    <div className="card" style={{ padding: "14px 16px 13px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span className="eyebrow">{label}</span>
        {dot && (
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: dotColor,
              boxShadow: dot === "ok" ? "0 0 0 3px var(--ok-soft)" : undefined,
              animation: dot === "ok" ? "skeletonPulse 2.4s ease-in-out infinite" : undefined,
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
    </div>
  );
}

function SectionTitle({ children, aside }: { children: string; aside?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
      <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{children}</h2>
      {aside}
    </div>
  );
}

export default function Cockpit() {
  const qc = useQueryClient();

  const metrics = useQuery({ queryKey: ["metrics"], queryFn: fetchMetrics, refetchInterval: 15_000 });
  const runs = useQuery({ queryKey: ["runs", "cockpit"], queryFn: () => executionsApi.all({ per_page: "8" }) });
  const approvals = useQuery({
    queryKey: ["approvals", "pending"],
    queryFn: () => approvalsApi.pending(),
    refetchInterval: 20_000,
  });
  const workflows = useQuery({ queryKey: ["workflows"], queryFn: () => workflowsApi.list() });

  const run = useMutation({
    mutationFn: (id: number) => workflowsApi.execute(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["runs"] });
    },
  });

  const respond = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: "approved" | "rejected" }) =>
      approvalsApi.respond(id, decision),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
  });

  const m = metrics.data ?? {};
  const up = m["workless_up"];
  const heartbeat = m["workless_heartbeat_timestamp"];
  const hbAge = heartbeat ? Math.max(0, Math.round(Date.now() / 1000 - heartbeat)) : null;
  const pending = approvals.data?.data ?? [];

  // File d'attention : la même « une » que le Tableau web — ce qui demande une
  // décision, en tête. L'ancre est le run le plus récent, pas l'horloge.
  const recentRuns = runs.data?.data ?? [];
  const failedRecent = (() => {
    const anchor = recentRuns.reduce((max, r) => {
      const t = Date.parse(r.started_at ?? r.created_at ?? "");
      return Number.isFinite(t) && t > max ? t : max;
    }, 0);
    if (!anchor) return [];
    return recentRuns.filter((r) => {
      if (r.status !== "failed") return false;
      const t = Date.parse(r.started_at ?? r.created_at ?? "");
      return Number.isFinite(t) && anchor - t < 24 * 3600 * 1000;
    });
  })();
  const queueFailed = Number(m["workless_queue_failed"] ?? 0);

  const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div className="eyebrow">01 — moteur</div>
          <h1 style={{ fontSize: 38, marginTop: 2, lineHeight: 1.05 }}>Cockpit</h1>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="eyebrow" style={{ textTransform: "capitalize", letterSpacing: "0.08em" }}>
            {today}
          </div>
        </div>
      </div>

      {metrics.isError && (
        <div style={{ marginTop: 12 }}>
          <ErrorCard message={`Métriques illisibles : ${(metrics.error as Error).message}`} />
        </div>
      )}

      {(pending.length > 0 || failedRecent.length > 0 || queueFailed > 0) && (
        <div
          className="card"
          role="region"
          aria-label="À traiter"
          style={{
            marginTop: 16,
            padding: "10px 14px",
            display: "flex",
            flexWrap: "wrap",
            gap: 14,
            alignItems: "baseline",
          }}
        >
          <span className="eyebrow">à traiter</span>
          {pending.length > 0 && (
            <Link to="/approvals" style={{ fontSize: 13 }}>
              {pending.length} approbation{pending.length > 1 ? "s" : ""} en attente →
            </Link>
          )}
          {failedRecent.length > 0 && (
            <Link to={`/runs/${failedRecent[0].id}`} style={{ fontSize: 13 }}>
              {failedRecent.length} run{failedRecent.length > 1 ? "s" : ""} en échec dans les
              dernières 24 h →
            </Link>
          )}
          {queueFailed > 0 && (
            <Link to="/queue" style={{ fontSize: 13 }}>
              {queueFailed} job{queueFailed > 1 ? "s" : ""} en échec dans la queue →
            </Link>
          )}
        </div>
      )}

      <Reveal
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 12,
          margin: "20px 0 26px",
        }}
      >
        <Tile
          label="Instance"
          value={up === 1 ? "en ligne" : up === 0 ? "hors ligne" : "—"}
          hint={metrics.isLoading ? "…" : "workless_up"}
          dot={up === 1 ? "ok" : up === 0 ? "brick" : "idle"}
        />
        <Tile
          label="Heartbeat"
          value={hbAge === null ? "—" : `${hbAge} s`}
          hint="dernier tick du scheduler"
          dot={hbAge !== null && hbAge < 90 ? "ok" : hbAge !== null ? "brick" : "idle"}
        />
        <Tile
          label="Queue"
          value={`${m["workless_queue_pending"] ?? 0} / ${m["workless_queue_failed"] ?? 0}`}
          hint="en attente / en échec"
        />
        <Tile
          label="Approbations"
          value={`${pending.length}`}
          hint="en attente de réponse"
          dot={pending.length > 0 ? "ok" : "idle"}
        />
      </Reveal>

      <Reveal
        delay={0.08}
        style={{ display: "grid", gridTemplateColumns: "1.55fr 1fr", gap: 18, alignItems: "start" }}
      >
        <div>
          <SectionTitle
            aside={
              <Link to="/runs" style={{ fontSize: 12 }}>
                tous les runs →
              </Link>
            }
          >
            Derniers runs
          </SectionTitle>
          <div className="card">
            {runs.isError && <ErrorCard message={(runs.error as Error).message} />}
            {runs.isLoading && <Empty>Chargement…</Empty>}
            {runs.data && runs.data.data.length === 0 && <Empty>Aucun run encore.</Empty>}
            {runs.data && runs.data.data.length > 0 && (
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Workflow</th>
                    <th>Statut</th>
                    <th>Durée</th>
                    <th>Quand</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.data.data.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">
                        <Link to={`/runs/${r.id}`}>{r.id}</Link>
                      </td>
                      <td>{r.workflow?.name ?? `#${r.workflow_id}`}</td>
                      <td>
                        <StatusPill status={r.status} />
                      </td>
                      <td className="mono">{fmtDuration(r.duration_ms)}</td>
                      <td style={{ color: "var(--faint)" }}>{fmtRelative(r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div style={{ marginTop: 22 }}>
            <SectionTitle
              aside={
                <Link to="/workflows" style={{ fontSize: 12 }}>
                  tous les workflows →
                </Link>
              }
            >
              Workflows
            </SectionTitle>
            <div className="card">
              {workflows.isLoading && <Empty>Chargement…</Empty>}
              {workflows.data && workflows.data.data.length === 0 && <Empty>Aucun workflow.</Empty>}
              {workflows.data && workflows.data.data.length > 0 && (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Nom</th>
                      <th>Statut</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {workflows.data.data.slice(0, 12).map((w) => (
                      <tr key={w.id}>
                        <td>
                          <Link to={`/workflows/${w.id}`}>{w.name}</Link>
                        </td>
                        <td>
                          <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
                            {workflowStatusLabel(w.status)}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            className="btn sm"
                            disabled={run.isPending}
                            onClick={() => run.mutate(w.id)}
                            title="Lancer une exécution"
                          >
                            Lancer
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        <div>
          <SectionTitle>À toi de jouer</SectionTitle>
          <div className="card">
            {approvals.isError && <ErrorCard message={(approvals.error as Error).message} />}
            {approvals.isLoading && <Empty>Chargement…</Empty>}
            {approvals.data && pending.length === 0 && <Empty>Rien à approuver.</Empty>}
            {pending.map((a) => (
              <div key={a.id} style={{ padding: "12px 14px", borderBottom: "1px solid var(--rule)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>{a.workflow_name ?? `workflow #${a.workflow_id}`}</strong>
                  <span className="eyebrow">{fmtRelative(a.requested_at)}</span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 3 }}>{a.message ?? "—"}</p>
                <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                  <button
                    className="btn sm primary"
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: a.id, decision: "approved" })}
                  >
                    Approuver
                  </button>
                  <button
                    className="btn sm danger"
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: a.id, decision: "rejected" })}
                  >
                    Rejeter
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Reveal>
    </div>
  );
}
