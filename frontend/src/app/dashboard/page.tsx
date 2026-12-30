"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { approvalsApi, executionsApi, workflowsApi } from "@/lib/api";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import { ExecutionStatus } from "@/components/execution-status";
import { formatDuration } from "@/lib/format";
import { CountUp, Sparkline } from "@/components/motion/motion";

function timeAgo(iso: string | null): string {
  if (!iso) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `il y a ${seconds} s`;
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return `il y a ${Math.floor(seconds / 86_400)} j`;
}

/**
 * The home page is a statement, not a wall of cards: four figures on one ruled
 * line, then the ledger of what actually happened. Nothing is invented — an
 * empty instance shows zeros, not placeholder numbers.
 */
export default function DashboardPage() {
  const workflows = useQuery({
    queryKey: ["workflows", "dashboard"],
    queryFn: () => workflowsApi.list(),
  });

  const executions = useQuery({
    queryKey: ["executions", "dashboard"],
    queryFn: () => executionsApi.all({ per_page: "100" }),
  });

  const approvals = useQuery({
    queryKey: ["approvals", "dashboard"],
    queryFn: () => approvalsApi.pending(),
  });

  const runs = executions.data?.data ?? [];
  const pendingApprovals = approvals.data?.data ?? [];
  // Ce qui a échoué dans les dernières 24 h : ce qui demande un regard, pas
  // l'histoire complète (la liste des exécutions la porte). L'ancre est le run
  // le plus récent, pas l'horloge — le rendu reste pur (react-hooks/purity).
  const failedRecent = (() => {
    const anchor = runs.reduce((max, run) => {
      const when = Date.parse(run.started_at ?? run.created_at ?? "");
      return Number.isFinite(when) && when > max ? when : max;
    }, 0);
    if (!anchor) return [];
    return runs.filter((run) => {
      if (run.status !== "failed") return false;
      const when = Date.parse(run.started_at ?? run.created_at ?? "");
      return Number.isFinite(when) && anchor - when < 24 * 3600 * 1000;
    });
  })();
  const total = executions.data?.total ?? 0;
  const finished = runs.filter((run) =>
    ["completed", "completed_with_errors", "failed"].includes(run.status)
  );
  const succeeded = runs.filter((run) => run.status === "completed").length;
  const successRate = finished.length
    ? `${Math.round((succeeded / finished.length) * 100)} %`
    : "—";

  const durations = runs
    .map((run) => run.duration_ms)
    .filter((value): value is number => typeof value === "number")
    .sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;

  const recent = runs.slice(0, 8);

  // Les séries des sparklines : dérivées des runs déjà lus, dans l'ordre
  // chronologique. Rien d'inventé — une série de moins de deux points ne
  // dessine rien (Sparkline rend null).
  const ordered = [...runs].sort((a, b) =>
    (a.started_at ?? a.created_at ?? "").localeCompare(b.started_at ?? b.created_at ?? "")
  );
  const finishedInOrder = ordered.filter((run) =>
    ["completed", "completed_with_errors", "failed"].includes(run.status)
  );
  const successSeries = (() => {
    const last = finishedInOrder.slice(-30);
    if (last.length < 2) return [];
    const out: number[] = [];
    for (let i = 3; i <= last.length; i += 3) {
      const window = last.slice(0, i);
      out.push((window.filter((r) => r.status === "completed").length / window.length) * 100);
    }
    return out;
  })();
  const durationSeries = ordered
    .map((r) => r.duration_ms)
    .filter((value): value is number => typeof value === "number")
    .slice(-30);
  const volumeSeries = (() => {
    const days: Record<string, number> = {};
    // L'ancre est le jour du run le plus récent, pas l'horloge : le rendu
    // reste pur (react-hooks/purity) et la série ne bouge pas entre deux
    // rendus du même jeu de données.
    const last = ordered[ordered.length - 1];
    if (!last) return [];
    const anchor = Date.parse(last.started_at ?? last.created_at ?? "");
    if (!Number.isFinite(anchor)) return [];
    for (let d = 13; d >= 0; d--) {
      days[new Date(anchor - d * 86_400_000).toISOString().slice(0, 10)] = 0;
    }
    for (const r of ordered) {
      const key = (r.started_at ?? r.created_at ?? "").slice(0, 10);
      if (key in days) days[key] += 1;
    }
    return Object.values(days);
  })();

  return (
    <div>
      <Masthead
        index="01 — sommaire"
        title="État du moteur"
        description="Ce que l'instance a exécuté, et dans quel état elle se trouve maintenant."
        meta={
          <>
            <MetaItem label="workflows" value={workflows.data?.data?.length ?? "—"} />
            <MetaItem label="exécutions" value={total} />
            <MetaItem
              label="lu à"
              value={new Date().toLocaleTimeString("fr-FR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            />
          </>
        }
      />

      {/* La file d'attention : ce qui demande une décision, en tête — pas une
          grille de chiffres qui ne dit pas quoi faire. Rien à traiter = rien. */}
      {(pendingApprovals.length > 0 || failedRecent.length > 0) && (
        <section aria-label="À traiter" className="border-b border-rule">
          <p className="eyebrow px-6 pt-5">à traiter</p>
          <ul className="mt-2">
            {pendingApprovals.length > 0 && (
              <li className="border-t border-rule">
                <Link
                  href="/dashboard/approvals"
                  className="group flex items-baseline justify-between gap-3 px-6 py-3 hover:bg-raised/40"
                >
                  <span className="text-[13px] text-paper group-hover:text-signal-text">
                    {pendingApprovals.length} approbation
                    {pendingApprovals.length > 1 ? "s" : ""} en attente
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    traiter →
                  </span>
                </Link>
              </li>
            )}
            {failedRecent.length > 0 && (
              <li className="border-t border-rule">
                <Link
                  href={`/dashboard/executions/${failedRecent[0].id}`}
                  className="group flex items-baseline justify-between gap-3 px-6 py-3 hover:bg-raised/40"
                >
                  <span className="text-[13px] text-paper group-hover:text-signal-text">
                    {failedRecent.length} run{failedRecent.length > 1 ? "s" : ""} en échec dans
                    les dernières 24 h
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    dernier #{failedRecent[0].id} →
                  </span>
                </Link>
              </li>
            )}
          </ul>
        </section>
      )}

      {/* The statement: four figures on one line, separated by hairlines */}
      <section className="grid grid-cols-2 border-b border-rule md:grid-cols-4">
        {([
          {
            label: "workflows",
            value: String(workflows.data?.data?.length ?? "—"),
            count: workflows.data?.data?.length,
            note: "définitions dans cet espace",
          },
          {
            label: "exécutions",
            value: String(total),
            count: total,
            note: "depuis l'installation",
            spark: volumeSeries,
          },
          {
            label: "taux de succès",
            value: successRate,
            note: `${finished.length} derniers runs terminés`,
            spark: successSeries,
          },
          {
            label: "durée médiane",
            value: formatDuration(median),
            note: `${durations.length} runs mesurés`,
            spark: durationSeries,
          },
        ] as { label: string; value: string; count?: number; note: string; spark?: number[] }[]).map(
          (stat, index) => (
          <div
            key={stat.label}
            className={
              "px-6 py-6 " +
              (index % 2 === 1 ? "border-l border-rule " : "") +
              (index >= 2 ? "border-t border-rule md:border-t-0 " : "") +
              (index === 2 ? "md:border-l md:border-rule " : "")
            }
          >
            <p className="eyebrow">{stat.label}</p>
            <p className="numeral mt-3 text-[40px] leading-none">
              {typeof stat.count === "number" ? <CountUp value={stat.count} /> : stat.value}
            </p>
            <p className="mt-2 text-[11px] text-faint">{stat.note}</p>
            {stat.spark && stat.spark.length > 1 && (
              <Sparkline
                values={stat.spark}
                className="mt-3 text-signal-text"
                label={`${stat.label} — évolution récente`}
              />
            )}
          </div>
        ))}
      </section>

      {/* The ledger */}
      <section className="grid grid-cols-1 xl:grid-cols-[1fr_320px]">
        <div className="border-b border-rule xl:border-b-0 xl:border-r">
          <div className="flex items-baseline justify-between px-6 pb-3 pt-6">
            <h2 className="font-display text-[20px]">Dernières exécutions</h2>
            <Link
              href="/dashboard/executions"
              className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted hover:text-signal-text"
            >
              tout voir
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="ledger">
            <thead>
              <tr>
                <th className="w-16">#</th>
                <th>workflow</th>
                <th>statut</th>
                <th className="text-right">durée</th>
                <th className="text-right">quand</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((run) => (
                <tr key={run.id}>
                  <td className="font-mono text-[11px] tabular-nums text-faint">{run.id}</td>
                  <td className="max-w-[22rem] truncate">
                    <Link href={`/dashboard/executions/${run.id}`} className="hover:text-signal-text">
                      {run.workflow?.name ?? `workflow #${run.workflow_id}`}
                    </Link>
                  </td>
                  <td>
                    <ExecutionStatus status={run.status} />
                  </td>
                  <td className="text-right font-mono text-[11px] tabular-nums text-muted">
                    {formatDuration(run.duration_ms)}
                  </td>
                  <td className="text-right font-mono text-[11px] text-faint">
                    {timeAgo(run.started_at ?? run.created_at)}
                  </td>
                </tr>
              ))}
              {!recent.length && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[13px] text-faint">
                    {executions.isLoading
                      ? "Lecture…"
                      : executions.isError
                        ? "Impossible de lire les exécutions — l'API n'a pas répondu."
                        : "Aucune exécution. Lancez un workflow pour commencer."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>

        {/* Where to go next: ruled links, not tiles */}
        <div className="px-6 py-6">
          <p className="eyebrow">commencer</p>
          <ul className="mt-3 border-t border-rule">
            {[
              ["Créer un workflow", "builder visuel, puis un run", "/dashboard/workflows"],
              ["Parler à l'assistant", "il lit l'état, il ne l'invente pas", "/dashboard/assistant"],
              ["Brancher une intégration", "Discord, Telegram, email", "/dashboard/integrations"],
            ].map(([title, note, href]) => (
              <li key={href} className="border-b border-rule">
                <Link href={href} className="group flex items-start justify-between gap-3 py-3.5">
                  <span>
                    <span className="block text-[13px] text-paper group-hover:text-signal-text">
                      {title}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-faint">{note}</span>
                  </span>
                  <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-faint group-hover:text-signal-text" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
