"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, GitCompare, History, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { JsonBlock } from "@/components/ui/JsonBlock";
import { executionsApi } from "@/lib/api";
import { STATUS_STYLES } from "@/lib/status-styles";
import type { Execution, ExecutionStepResult } from "@/types";

const LOG_STYLES: Record<string, string> = {
  info: "text-zinc-400",
  debug: "text-zinc-600",
  warn: "text-amber-400",
  error: "text-rose-400",
};

function formatDuration(ms: number | null | undefined): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

function stepDuration(result: ExecutionStepResult): string {
  if (!result.started_at) return "—";
  const end = result.completed_at ? new Date(result.completed_at).getTime() : Date.now();
  return formatDuration(end - new Date(result.started_at).getTime());
}

export default function ExecutionDetailPage() {
  const params = useParams();
  const executionId = Number(params.id);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["execution", executionId],
    queryFn: () => executionsApi.get(executionId),
    enabled: !!executionId,
  });

  const execution: Execution | undefined = data?.data;

  // Live view: the page used to render the one snapshot it fetched on load, so
  // a run in progress never moved. The stream pushes a full execution payload
  // on each change and closes itself when the run reaches a terminal status.
  const [live, setLive] = useState(false);

  const status = execution?.status;

  useEffect(() => {
    if (!executionId || !status) return;

    const terminal = ["completed", "completed_with_errors", "failed", "cancelled"];

    // Nothing to stream once the run is over; the fetched snapshot is final.
    if (terminal.includes(status)) return;

    const stop = executionsApi.stream(
      executionId,
      (snapshot) => {
        queryClient.setQueryData(["execution", executionId], { data: snapshot });
        // The badge means "frames are arriving", not "we opened a connection".
        setLive(!terminal.includes(snapshot.status));
      },
      () => setLive(false)
    );

    return () => stop();
  }, [executionId, status, queryClient]);

  const retry = useMutation({
    mutationFn: () => executionsApi.retry(executionId),
    onSuccess: (result) => {
      toast.success(
        result.resumed_from_step_id
          ? `Rejeu lancé depuis l'étape #${result.resumed_from_step_id}`
          : "Rejeu lancé depuis le début"
      );
      queryClient.invalidateQueries({ queryKey: ["execution", executionId] });
      queryClient.invalidateQueries({ queryKey: ["executions"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  // Replays the definition this run used, on a copy of the graph: the current
  // workflow may have changed since, which is exactly what `retry` does not fix.
  const replay = useMutation({
    mutationFn: () => executionsApi.replay(executionId),
    onSuccess: (result) => {
      toast.success(`Rejeu à l'identique lancé (#${result.data.id})`);
      queryClient.invalidateQueries({ queryKey: ["executions"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const downloadAudit = async () => {
    try {
      const blob = await executionsApi.audit(executionId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `workless-execution-${executionId}.audit.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Pack d'audit téléchargé");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const cancel = useMutation({
    mutationFn: () => executionsApi.cancel(executionId),
    onSuccess: () => {
      toast.success("Exécution annulée");
      queryClient.invalidateQueries({ queryKey: ["execution", executionId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (isLoading || !execution) {
    return <div className="p-10 text-sm text-zinc-500">Chargement…</div>;
  }

  const finished = ["completed", "completed_with_errors", "failed", "cancelled"].includes(execution.status);
  const active = ["pending", "running", "paused"].includes(execution.status);
  const steps = execution.step_results ?? [];
  const logs = execution.logs ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <Link href="/dashboard/executions" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300">
            <ArrowLeft className="h-3.5 w-3.5" /> Exécutions
          </Link>
          <h1 className="text-2xl font-bold text-zinc-100">
            {execution.workflow?.name || `Workflow #${execution.workflow_id}`}
            <span className="ml-2 text-base font-normal text-zinc-600">#{execution.id}</span>
          </h1>
          <div className="flex items-center gap-2 text-sm text-zinc-500">
            <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLES[execution.status] || "bg-zinc-800"}`}>
              {execution.status.replace("_", " ")}
            </span>
            <span>déclenché par {execution.triggered_by}</span>
            <span>· {formatDuration(execution.duration_ms)}</span>
            <span>· {new Date(execution.created_at).toLocaleString("fr-FR")}</span>
            {live && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> en direct
              </span>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="border-zinc-700" onClick={downloadAudit}>
            <Download className="mr-1 h-4 w-4" /> Pack d&apos;audit
          </Button>
          <Link
            href={`/dashboard/executions/${executionId}/compare`}
            className="inline-flex h-8 items-center gap-2 rounded-md border border-zinc-700 px-3 text-xs text-zinc-300 transition-colors hover:bg-zinc-800"
          >
            <GitCompare className="h-4 w-4" /> Comparer
          </Link>
          {finished && (
            <>
              <Button size="sm" variant="outline" className="border-zinc-700" disabled={retry.isPending} onClick={() => retry.mutate()}>
                <RotateCcw className="mr-1 h-4 w-4" /> Rejouer
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-zinc-700"
                disabled={replay.isPending}
                onClick={() => replay.mutate()}
                title="Rejoue la définition de cette exécution, même si le workflow a changé"
              >
                <History className="mr-1 h-4 w-4" /> Rejeu à l&apos;identique
              </Button>
            </>
          )}
          {active && (
            <Button size="sm" variant="outline" className="border-zinc-700" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              <XCircle className="mr-1 h-4 w-4" /> Annuler
            </Button>
          )}
        </div>
      </div>

      {execution.error_message && (
        <div className="rounded-md border border-rose-900/60 bg-rose-950/30 p-3 text-sm text-rose-300">
          {execution.error_message}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Étapes ({steps.length})
        </h2>
        {steps.length === 0 ? (
          <Card className="border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-500">
            Aucune étape exécutée.
          </Card>
        ) : (
          <div className="space-y-2">
            {steps.map((result) => (
              <Card key={result.id} className="border-zinc-800 bg-zinc-900 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-zinc-200">
                      {result.step?.label || `Step #${result.step_id}`}
                      <span className="ml-2 text-xs text-zinc-600">{result.step?.step_type}</span>
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {result.attempt_number} tentative(s) · {stepDuration(result)}
                      {result.pass && result.pass > 1 ? ` · ${result.pass} passages (boucle)` : ""}
                    </p>
                  </div>
                  <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLES[result.status] || "bg-zinc-800 text-zinc-400"}`}>
                    {result.status}
                  </span>
                </div>

                {result.error_message && (
                  <p className="mt-2 rounded bg-rose-950/40 px-2 py-1 text-xs text-rose-300">{result.error_message}</p>
                )}

                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-300">
                    Données (sortie / entrée)
                  </summary>
                  <div className="mt-2 grid gap-2 lg:grid-cols-2">
                    <JsonBlock value={result.output_data} />
                    <JsonBlock value={result.input_data} muted />
                  </div>
                </details>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Logs ({logs.length})
        </h2>
        <Card className="border-zinc-800 bg-zinc-900 p-3">
          {logs.length === 0 ? (
            <p className="p-3 text-sm text-zinc-500">Aucun log.</p>
          ) : (
            <ul className="space-y-1 font-mono text-[11px]">
              {logs.map((log) => (
                <li key={log.id} className="flex gap-2">
                  <span className="shrink-0 text-zinc-600">
                    {new Date(log.created_at).toLocaleTimeString("fr-FR")}
                  </span>
                  <span className={`w-12 shrink-0 uppercase ${LOG_STYLES[log.level] || "text-zinc-500"}`}>
                    {log.level}
                  </span>
                  <span className="text-zinc-300">{log.message}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  );
}
