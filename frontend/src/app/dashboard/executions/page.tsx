"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { executionsApi } from "@/lib/api";
import { EXECUTION_FILTERS } from "@/lib/status-styles";
import { ExecutionStatus } from "@/components/execution-status";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import type { Execution } from "@/types";

function formatDuration(ms: number | null | undefined): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

function isFinished(execution: Execution): boolean {
  return ["completed", "completed_with_errors", "failed", "cancelled"].includes(execution.status);
}

/** A 2px mark on the left edge of the row: the run's state, read down the column. */
const STATUS_BAR: Record<string, string> = {
  completed: "border-l-ok",
  completed_with_errors: "border-l-ochre",
  failed: "border-l-brick",
  running: "border-l-ochre",
  paused: "border-l-ochre",
  cancelled: "border-l-rule-strong",
  pending: "border-l-rule-strong",
};

export default function ExecutionsPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();

  const { data, isLoading, isError } = useQuery({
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
    <div>
      <Masthead
        index="04 — moteur"
        title="Exécutions"
        description="Chaque ligne est un run terminé ou en cours. Le filet de gauche donne l&apos;état ; le workflow garde la version qui a produit le run."
        meta={
          <>
            <MetaItem label="total" value={data ? data.total : "—"} />
            <MetaItem
              label="page"
              value={data ? `${data.current_page} / ${data.last_page}` : "—"}
            />
          </>
        }
      />

      {/* Filters as a ruled index, not a row of boxes */}
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-b border-rule px-6 py-3">
        <span className="eyebrow">filtrer</span>
        {EXECUTION_FILTERS.map((value) => (
          <button
            key={value || "all"}
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
            className={
              "font-mono text-[11px] lowercase tracking-[0.02em] transition-colors " +
              (status === value
                ? "border-b-2 border-signal pb-0.5 text-paper"
                : "pb-0.5 text-muted hover:text-paper")
            }
          >
            {value === "" ? "toutes" : value.replace(/_/g, " ")}
          </button>
        ))}
        {/* The count sits with the filter it belongs to: what you are looking at,
            not a headline. */}
        {data && (
          <span className="ml-auto font-mono text-[11px] text-faint">
            {data.total} exécution(s)
          </span>
        )}
      </div>

      {/* An API failure is not an empty workspace: without this branch the
          page told a broken API apart from "no runs yet" by showing the same
          empty state (#92). */}
      {isError ? (
        <div className="px-6 py-10">
          <div className="rounded-md border border-brick/40 bg-brick/10 p-3 text-sm text-brick">
            Impossible de charger les exécutions.
          </div>
        </div>
      ) : isLoading ? (
        <p className="px-6 py-10 text-[13px] text-faint">Lecture…</p>
      ) : executions.length === 0 ? (
        <div className="px-6 py-16">
          <p className="font-display text-[22px] text-paper">Aucune exécution</p>
          <p className="mt-2 max-w-md text-[13px] text-muted">
            Lancez un workflow pour voir apparaître une ligne ici — c&apos;est le seul
            endroit où l&apos;état d&apos;un run est écrit.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
        <table className="ledger">
          <thead>
            <tr>
              <th className="w-20">#</th>
              <th>workflow</th>
              <th className="w-44">statut</th>
              <th className="w-28">déclencheur</th>
              <th className="w-24 text-right">durée</th>
              <th className="w-40 text-right">date</th>
              <th className="w-36 text-right">actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((execution) => (
              <tr
                key={execution.id}
                className={"border-l-2 " + (STATUS_BAR[execution.status] ?? "border-l-rule")}
              >
                <td className="font-mono text-[11px] tabular-nums text-faint">
                  <Link href={`/dashboard/executions/${execution.id}`} className="hover:text-paper">
                    {execution.id}
                  </Link>
                </td>
                <td className="max-w-[24rem] truncate">
                  <Link
                    href={`/dashboard/workflows/${execution.workflow_id}`}
                    className="text-paper hover:text-signal-text"
                  >
                    {execution.workflow?.name || `Workflow #${execution.workflow_id}`}
                  </Link>
                  {execution.error_message && (
                    <p
                      className="mt-0.5 max-w-[26rem] truncate text-[11px] text-brick"
                      title={execution.error_message}
                    >
                      {execution.error_message}
                    </p>
                  )}
                </td>
                <td>
                  <ExecutionStatus status={execution.status} />
                </td>
                <td className="font-mono text-[11px] lowercase text-muted">
                  {execution.triggered_by}
                </td>
                <td className="text-right font-mono text-[11px] tabular-nums text-muted">
                  {formatDuration(execution.duration_ms)}
                </td>
                <td className="text-right font-mono text-[11px] text-faint">
                  {new Date(execution.created_at).toLocaleString("fr-FR", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </td>
                <td>
                  <div className="flex justify-end gap-3">
                    {isFinished(execution) && (
                      <button
                        className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted hover:text-paper disabled:opacity-40"
                        disabled={retry.isPending}
                        onClick={() => retry.mutate(execution.id)}
                        title="Rejouer cette exécution"
                      >
                        <RotateCcw className="mr-1 inline h-3 w-3 align-[-2px]" />
                        rejouer
                      </button>
                    )}
                    {["pending", "running", "paused"].includes(execution.status) && (
                      <button
                        className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted hover:text-brick disabled:opacity-40"
                        disabled={cancel.isPending}
                        onClick={() => cancel.mutate(execution.id)}
                        title="Annuler cette exécution"
                      >
                        <XCircle className="mr-1 inline h-3 w-3 align-[-2px]" />
                        annuler
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      {/* A pager with two dead buttons above an empty table is noise: #11 asked
          for no pager at zero results, so the count line carries the state. */}
      {data && data.total > 0 && (
        <div className="flex items-center justify-end gap-4 border-t border-rule px-6 py-3">
          <span className="font-mono text-[11px] text-faint">
            page {data.current_page} / {data.last_page}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-7"
            disabled={data.current_page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            précédent
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7"
            disabled={data.current_page >= data.last_page}
            onClick={() => setPage((p) => p + 1)}
          >
            suivant
          </Button>
        </div>
      )}
    </div>
  );
}
