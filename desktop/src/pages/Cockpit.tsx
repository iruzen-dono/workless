import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { approvalsApi, executionsApi, workflowsApi } from "../lib/api";
import { getServerUrl } from "../lib/session";
import { Empty, ErrorCard, PageHeader, StatusPill } from "../components/ui";
import { fmtDuration, fmtRelative } from "../lib/format";

async function fetchMetrics(): Promise<Record<string, number>> {
  const res = await fetch(`${getServerUrl()}/api/metrics`);
  if (!res.ok) throw new Error(`metrics ${res.status}`);
  const text = await res.text();
  const out: Record<string, number> = {};
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*(?:\{[^}]*\})?)\s+([-+0-9.eE]+)$/);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card" style={{ padding: "10px 12px", minWidth: 0 }}>
      <div className="eyebrow">{label}</div>
      <div style={{ fontFamily: "var(--mono)", fontSize: 20, marginTop: 2, lineHeight: 1.2 }}>{value}</div>
      {hint && <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

export default function Cockpit() {
  const qc = useQueryClient();

  const metrics = useQuery({ queryKey: ["metrics"], queryFn: fetchMetrics, refetchInterval: 15_000 });
  const runs = useQuery({ queryKey: ["runs", "cockpit"], queryFn: () => executionsApi.all({ per_page: "8" }) });
  const approvals = useQuery({ queryKey: ["approvals", "pending"], queryFn: () => approvalsApi.pending(), refetchInterval: 20_000 });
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

  return (
    <div>
      <PageHeader eyebrow="01 — moteur" title="Cockpit">
        L&apos;état de l&apos;instance en un coup d&apos;œil.
      </PageHeader>

      {metrics.isError && <ErrorCard message={`Métriques illisibles : ${(metrics.error as Error).message}`} />}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, marginBottom: 18 }}>
        <Tile
          label="Instance"
          value={up === 1 ? "en ligne" : up === 0 ? "hors ligne" : "—"}
          hint={metrics.isLoading ? "…" : "workless_up"}
        />
        <Tile
          label="Heartbeat"
          value={hbAge === null ? "—" : `${hbAge} s`}
          hint="dernier tick du scheduler"
        />
        <Tile
          label="Queue"
          value={`${m["workless_queue_pending"] ?? 0} / ${m["workless_queue_failed"] ?? 0}`}
          hint="en attente / en échec"
        />
        <Tile label="Approbations" value={`${pending.length}`} hint="en attente de réponse" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 16, alignItems: "start" }}>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
            <h2 style={{ fontSize: 14, fontWeight: 600 }}>Runs récents</h2>
            <Link to="/runs" style={{ fontSize: 11 }}>
              tous les runs →
            </Link>
          </div>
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

          <h2 style={{ fontSize: 14, fontWeight: 600, marginTop: 18, marginBottom: 6 }}>Workflows</h2>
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
                          {w.status}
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

        <div>
          <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Approbations en attente</h2>
          <div className="card">
            {approvals.isError && <ErrorCard message={(approvals.error as Error).message} />}
            {approvals.isLoading && <Empty>Chargement…</Empty>}
            {approvals.data && pending.length === 0 && <Empty>Rien à approuver.</Empty>}
            {pending.map((a) => (
              <div key={a.id} style={{ padding: "10px 12px", borderBottom: "1px solid var(--rule)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 12 }}>{a.workflow_name ?? `workflow #${a.workflow_id}`}</strong>
                  <span className="eyebrow">{fmtRelative(a.requested_at)}</span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 2 }}>{a.message ?? "—"}</p>
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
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
      </div>
    </div>
  );
}
