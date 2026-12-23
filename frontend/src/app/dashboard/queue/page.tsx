"use client";

import { useState } from "react";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import { EmptyState } from "@/components/shell/empty-state";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Circle,
  Activity,
  AlertCircle,
  RotateCcw,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QueryError } from "@/components/ui/query-error";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { queueApi } from "@/lib/api";
import type { FailedJob } from "@/lib/api";

const priorityColors: Record<string, { bg: string; text: string; bar: string; border: string }> = {
  high: {
    bg: "bg-brick/10",
    text: "text-brick",
    bar: "bg-brick",
    border: "border-brick/20",
  },
  default: {
    bg: "bg-ochre/10",
    text: "text-ochre",
    bar: "bg-ochre",
    border: "border-ochre/20",
  },
  low: {
    bg: "bg-ok/12",
    text: "text-ok",
    bar: "bg-ok",
    border: "border-ok/20",
  },
};

const priorityLabels: Record<string, string> = {
  high: "Priorité haute",
  default: "Priorité normale",
  low: "Priorité basse",
};

function ProgressBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 bg-raised rounded-md overflow-hidden">
        <div
          className={`h-full rounded-md transition-all duration-500 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs text-muted w-8 text-right font-mono">{value}</span>
    </div>
  );
}

function PriorityQueueCard({
  name,
  data,
  colorKey,
}: {
  name: string;
  data: { pending: number; delayed: number; reserved: number; total: number };
  colorKey: string;
}) {
  const colors = priorityColors[colorKey] || priorityColors.default;
  const maxVal = Math.max(data.pending, data.delayed, data.reserved, 1);

  return (
    <Card className={`border-rule bg-surface ${colors.border}`}>
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className={`w-2.5 h-2.5 rounded-md ${colors.bar}`} />
            <h3 className={`font-semibold text-sm ${colors.text}`}>{name}</h3>
          </div>
          <Badge
            variant="outline"
            className={`${colors.bg} ${colors.text} ${colors.border} text-xs`}
          >
            {data.total} au total
          </Badge>
        </div>
        <div className="space-y-2">
          <ProgressBar value={data.pending} max={maxVal} color={colors.bar} />
          <div className="flex justify-between text-xs">
            <span className="text-faint">En attente</span>
          </div>
          <ProgressBar value={data.reserved} max={maxVal} color={colors.bar} />
          <div className="flex justify-between text-xs">
            <span className="text-faint">Réservés</span>
          </div>
          <ProgressBar value={data.delayed} max={maxVal} color={colors.bar} />
          <div className="flex justify-between text-xs">
            <span className="text-faint">Différés</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function FailedJobsTable() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);

  const { data: failedData, isLoading, isError, refetch } = useQuery({
    queryKey: ["failed-jobs", page],
    queryFn: () => queueApi.failed(page, 10),
  });

  const jobs = failedData?.data || [];
  const meta = failedData?.meta;
  // The API reads a bounded window: when it was hit, the list is partial and
  // says so instead of passing for the whole backlog (#157).
  const truncated = meta?.truncated === true;

  const retryMutation = useMutation({
    mutationFn: (id: number) => queueApi.retry(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["failed-jobs"] });
      queryClient.invalidateQueries({ queryKey: ["queue-stats"] });
      toast.success("Job relancé");
    },
    onError: (err: Error) => {
      toast.error("Échec de la relance : " + err.message);
    },
  });

  const forgetMutation = useMutation({
    mutationFn: (id: number) => queueApi.forget(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["failed-jobs"] });
      queryClient.invalidateQueries({ queryKey: ["queue-stats"] });
      toast.success("Job retiré");
    },
    onError: (err: Error) => {
      toast.error("Échec du retrait : " + err.message);
    },
  });

  const retryAllMutation = useMutation({
    mutationFn: () => queueApi.retryAll(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["failed-jobs"] });
      queryClient.invalidateQueries({ queryKey: ["queue-stats"] });
      toast.success("Tous les jobs relancés");
    },
    onError: (err: Error) => {
      toast.error("Échec de la relance globale : " + err.message);
    },
  });

  const forgetAllMutation = useMutation({
    mutationFn: () => queueApi.forgetAll(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["failed-jobs"] });
      queryClient.invalidateQueries({ queryKey: ["queue-stats"] });
      toast.success("Tous les jobs en échec retirés");
    },
    onError: (err: Error) => {
      toast.error("Échec du retrait global : " + err.message);
    },
  });

  const truncatePayload = (payload: Record<string, unknown>) => {
    const str = JSON.stringify(payload);
    if (str.length > 60) return str.slice(0, 60) + "...";
    return str;
  };

  return (
    <Card className="border-rule bg-surface">
      <div className="p-4 border-b border-rule flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-5 w-5 text-brick" />
          <h2 className="text-lg font-semibold text-paper">Jobs en échec</h2>
          {meta && (
            <span className="text-xs text-faint">({meta.total} au total)</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted hover:text-paper text-xs"
            onClick={() => retryAllMutation.mutate()}
            disabled={retryAllMutation.isPending || jobs.length === 0}
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1" />
            Tout relancer
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-brick hover:text-brick text-xs"
            onClick={() => {
              if (confirm("Supprimer tous les jobs en échec ?")) {
                forgetAllMutation.mutate();
              }
            }}
            disabled={forgetAllMutation.isPending || jobs.length === 0}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" />
            Tout oublier
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="p-8 text-center text-faint">Chargement…</div>
      ) : isError ? (
        <QueryError what="Les jobs en échec" onRetry={() => refetch()} />
      ) : jobs.length === 0 ? (
        <EmptyState
          label="file d'échecs"
          title="Aucun job en échec"
          body="La file est saine. Un job apparaît ici quand le worker l'abandonne, avec son payload et le bouton pour le relancer."
        />
      ) : (
        <>
          {truncated && (
            <p className="mb-3 text-xs text-ochre">
              Vue partielle : seuls les échecs les plus récents sont chargés. Un backlog
              plus grand est un incident — la page ne le charge pas en entier.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule">
                  <th className="text-left px-4 py-3 text-faint font-medium text-xs uppercase tracking-wider">ID</th>
                  <th className="text-left px-4 py-3 text-faint font-medium text-xs uppercase tracking-wider">Queue</th>
                  <th className="text-left px-4 py-3 text-faint font-medium text-xs uppercase tracking-wider">Payload</th>
                  <th className="text-left px-4 py-3 text-faint font-medium text-xs uppercase tracking-wider">Échec le</th>
                  <th className="text-right px-4 py-3 text-faint font-medium text-xs uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job: FailedJob) => (
                  <tr key={job.id} className="border-b border-rule hover:bg-raised/30 transition-colors">
                    <td className="px-4 py-3 text-paper font-mono text-xs">#{job.id}</td>
                    <td className="px-4 py-3">
                      <Badge
                        variant="outline"
                        className={`text-xs ${
                          job.queue === "high"
                            ? "bg-brick/10 text-brick border-brick/30"
                            : job.queue === "low"
                            ? "bg-ok/12 text-ok border-ok/20"
                            : "bg-ochre/10 text-ochre border-ochre/20"
                        }`}
                      >
                        {job.queue}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-muted font-mono text-xs max-w-[200px] truncate">
                      <span title={JSON.stringify(job.payload)}>
                        {truncatePayload(job.payload)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted text-xs whitespace-nowrap">
                      {new Date(job.failed_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-faint hover:text-ok"
                          onClick={() => retryMutation.mutate(job.id)}
                          disabled={retryMutation.isPending}
                          title="Relancer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-faint hover:text-brick"
                          onClick={() => {
                            if (confirm("Supprimer ce job en échec ?")) {
                              forgetMutation.mutate(job.id);
                            }
                          }}
                          disabled={forgetMutation.isPending}
                          title="Oublier"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {meta && meta.last_page > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-rule">
              <span className="text-xs text-faint">
                Page {meta.current_page} sur {meta.last_page}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted hover:text-paper"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                {Array.from({ length: meta.last_page }, (_, i) => i + 1)
                  .filter((p) => {
                    // Show first, last, current, and neighbors
                    return (
                      p === 1 ||
                      p === meta.last_page ||
                      Math.abs(p - meta.current_page) <= 1
                    );
                  })
                  .map((p, idx, arr) => (
                    <span key={p} className="flex items-center">
                      {idx > 0 && arr[idx - 1] !== p - 1 && (
                        <span className="text-faint px-1">...</span>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className={`h-7 min-w-[28px] px-1 text-xs ${
                          p === page
                            ? "bg-signal/10 text-signal-text"
                            : "text-muted hover:text-paper"
                        }`}
                        onClick={() => setPage(p)}
                      >
                        {p}
                      </Button>
                    </span>
                  ))}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted hover:text-paper"
                  disabled={page >= meta.last_page}
                  onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export default function QueueMonitorPage() {
  const { data: statsData, isLoading: statsLoading } = useQuery({
    queryKey: ["queue-stats"],
    queryFn: queueApi.stats,
    refetchInterval: 10_000, // auto-refresh every 10s
  });

  const stats = statsData?.data;
  const queues = stats?.queues;

  return (
    <div className="p-6 space-y-6">
      <Masthead
        index="08 — système"
        title="Queue"
        description="Ce que les workers ont en main, et ce qui attend derrière."
        meta={
          <>
            <MetaItem label="workers actifs" value={stats?.active_workers ?? "—"} />
            <MetaItem label="en file" value={stats?.total_queued ?? "—"} />
          </>
        }
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="border-rule bg-surface relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-blue-600 to-cyan-600 opacity-5" />
          <CardContent className="p-4 relative z-10">
            <div className="flex items-center justify-between">
              <p className="text-sm text-faint">Jobs en file</p>
              <Circle className="h-5 w-5 text-ochre" />
            </div>
            <p className="text-3xl font-bold mt-2 text-paper">
              {statsLoading ? "..." : stats?.total_queued ?? 0}
            </p>
            <p className="text-xs text-faint mt-1">Total des jobs en attente</p>
          </CardContent>
        </Card>

        <Card className="border-rule bg-surface relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-emerald-600 to-teal-600 opacity-5" />
          <CardContent className="p-4 relative z-10">
            <div className="flex items-center justify-between">
              <p className="text-sm text-faint">Workers actifs</p>
              <Activity className="h-5 w-5 text-ok" />
            </div>
            <p className="text-3xl font-bold mt-2 text-paper">
              {statsLoading ? "..." : stats?.active_workers ?? 0}
            </p>
            <p className="text-xs text-faint mt-1">En cours de traitement</p>
          </CardContent>
        </Card>

        <Card className="border-rule bg-surface relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-red-600 to-rose-600 opacity-5" />
          <CardContent className="p-4 relative z-10">
            <div className="flex items-center justify-between">
              <p className="text-sm text-faint">Jobs en échec</p>
              <AlertCircle className="h-5 w-5 text-brick" />
            </div>
            <p className="text-3xl font-bold mt-2 text-paper">
              {statsLoading ? "..." : `${stats?.failed_jobs ?? 0}${stats?.failed_truncated ? "+" : ""}`}
            </p>
            <p className="text-xs text-faint mt-1">Demandent attention</p>
          </CardContent>
        </Card>
      </div>

      {/* Priority Queue Cards */}
      <div>
        <h2 className="text-lg font-semibold text-paper mb-3">
          Files par priorité
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {queues && (
            <>
              <PriorityQueueCard
                name={priorityLabels.high}
                data={queues.high}
                colorKey="high"
              />
              <PriorityQueueCard
                name={priorityLabels.default}
                data={queues.default}
                colorKey="default"
              />
              <PriorityQueueCard
                name={priorityLabels.low}
                data={queues.low}
                colorKey="low"
              />
            </>
          )}
          {!queues && statsLoading && (
            <>
              {[1, 2, 3].map((i) => (
                <Card key={i} className="border-rule bg-surface p-4 animate-pulse">
                  <div className="h-4 bg-raised w-24 mb-4" />
                  <div className="space-y-2">
                    <div className="h-2 bg-raised rounded" />
                    <div className="h-2 bg-raised w-3/4" />
                    <div className="h-2 bg-raised rounded" />
                    <div className="h-2 bg-raised w-3/4" />
                    <div className="h-2 bg-raised rounded" />
                    <div className="h-2 bg-raised w-3/4" />
                  </div>
                </Card>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Failed Jobs Table */}
      <FailedJobsTable />
    </div>
  );
}
