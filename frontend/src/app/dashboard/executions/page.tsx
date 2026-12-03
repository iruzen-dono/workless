"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlayCircle, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { executionsApi } from "@/lib/api";
import { STATUS_STYLES } from "@/lib/status-styles";
import type { Execution } from "@/types";

const FILTERS = ["", "failed", "completed_with_errors", "running", "paused", "completed"];

function formatDuration(ms: number | null | undefined): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

function isFinished(execution: Execution): boolean {
  return ["completed", "completed_with_errors", "failed", "cancelled"].includes(execution.status);
}

export default function ExecutionsPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["executions", status, page],
    queryFn: () =>
      executionsApi.all({
        ...(status ? { status } : {}),
        page: String(page),
      }),
    placeholderData: (prev) => prev,
  });

  const retry = useMutation({
    mutationFn: (id: number) => executionsApi.retry(id),
    onSuccess: (result) => {
      toast.success(
        result.resumed_from_step_id
          ? `Rejeu lancé depuis l'étape #${result.resumed_from_step_id}`
          : "Rejeu lancé depuis le début"
      );
      queryClient.invalidateQueries({ queryKey: ["executions"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const cancel = useMutation({
    mutationFn: (id: number) => executionsApi.cancel(id),
    onSuccess: () => {
      toast.success("Exécution annulée");
      queryClient.invalidateQueries({ queryKey: ["executions"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const executions: Execution[] = data?.data ?? [];

  // Runs that are still going get their own SSE stream, so a workflow started
  // from the builder stops saying "pending" here without a reload. Only the
  // active rows are streamed: a finished run cannot change any more.
  const [live, setLive] = useState<Record<number, Execution>>({});
  const activeIds = executions
    .filter((execution) => ["pending", "running", "paused"].includes(execution.status))
    .map((execution) => execution.id)
    .join(",");

  useEffect(() => {
    if (!activeIds) return;

    const stops = activeIds.split(",").map((rawId) => {
      const id = Number(rawId);

      return executionsApi.stream(
        id,
        (snapshot) => setLive((previous) => ({ ...previous, [id]: snapshot })),
        () =>
          setLive((previous) => {
            const next = { ...previous };
            delete next[id];
            return next;
          })
      );
    });

    return () => stops.forEach((stop) => stop());
  }, [activeIds]);

  const rows = executions.map((execution) => live[execution.id] ?? execution);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100">Exécutions</h1>
          <p className="text-sm text-zinc-500 mt-1">
            {data ? `${data.total} exécution(s)` : "Historique des exécutions de workflows"}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((value) => (
            <button
              key={value || "all"}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={`rounded-md px-2.5 py-1 text-xs border ${
                status === value
                  ? "border-zinc-600 bg-zinc-800 text-zinc-100"
                  : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {value === "" ? "Toutes" : value.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>

      <Card className="border-zinc-800 bg-zinc-900 overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-zinc-500">Chargement…</div>
        ) : executions.length === 0 ? (
          <div className="p-12 text-center">
            <PlayCircle className="h-12 w-12 text-zinc-700 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-zinc-400 mb-2">Aucune exécution</h3>
            <p className="text-sm text-zinc-600">
              Lancez un workflow pour voir apparaître les exécutions ici.
            </p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-left text-xs uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-3">Workflow</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3">Déclencheur</th>
                <th className="px-4 py-3">Durée</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((execution) => (
                <tr key={execution.id} className="border-b border-zinc-800/60 last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/dashboard/workflows/${execution.workflow_id}`}
                      className="text-zinc-200 hover:text-violet-300"
                    >
                      {execution.workflow?.name || `Workflow #${execution.workflow_id}`}
                    </Link>
                    <Link
                      href={`/dashboard/executions/${execution.id}`}
                      className="ml-2 text-xs text-zinc-600 hover:text-violet-300"
                    >
                      #{execution.id}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        STATUS_STYLES[execution.status] || "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {execution.status.replace("_", " ")}
                    </span>
                    {execution.error_message && (
                      <p className="mt-1 max-w-xs truncate text-xs text-rose-400" title={execution.error_message}>
                        {execution.error_message}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{execution.triggered_by}</td>
                  <td className="px-4 py-3 text-zinc-400">{formatDuration(execution.duration_ms)}</td>
                  <td className="px-4 py-3 text-zinc-500">
                    {new Date(execution.created_at).toLocaleString("fr-FR")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {isFinished(execution) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 border-zinc-700 text-zinc-300"
                          disabled={retry.isPending}
                          onClick={() => retry.mutate(execution.id)}
                        >
                          <RotateCcw className="mr-1 h-3.5 w-3.5" />
                          Rejouer
                        </Button>
                      )}
                      {["pending", "running", "paused"].includes(execution.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 border-zinc-700 text-zinc-300"
                          disabled={cancel.isPending}
                          onClick={() => cancel.mutate(execution.id)}
                        >
                          <XCircle className="mr-1 h-3.5 w-3.5" />
                          Annuler
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* A pager with two dead buttons above an empty table is noise: #11 asked
          for no pager at zero results, so the count line carries the state. */}
      {data && data.total > 0 && (
        <div className="flex items-center justify-end gap-3 text-sm text-zinc-500">
          <span>
            Page {data.current_page} / {data.last_page}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7 border-zinc-700 text-zinc-300"
            disabled={data.current_page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Précédent
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 border-zinc-700 text-zinc-300"
            disabled={data.current_page >= data.last_page}
            onClick={() => setPage((p) => p + 1)}
          >
            Suivant
          </Button>
        </div>
      )}
    </div>
  );
}
