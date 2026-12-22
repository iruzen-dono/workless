"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, FileText, GitCompare, History, Link2, Link2Off, Pin, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { JsonBlock } from "@/components/ui/JsonBlock";
import { executionsApi } from "@/lib/api";
import { STATUS_STYLES } from "@/lib/status-styles";
import { RunRibbon } from "@/components/run-ribbon";
import { ExecutionStatus } from "@/components/execution-status";
import type { Execution, ExecutionStepResult } from "@/types";

const LOG_STYLES: Record<string, string> = {
  info: "text-muted",
  debug: "text-faint",
  warn: "text-ochre",
  error: "text-brick",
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
  // Revoking is irreversible for every link already sent, so it takes two clicks.
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const { data, isLoading, isError } = useQuery({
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

  // Retention deletes finished runs on a schedule. Pinning is the answer: the run
  // stays, and the page says so instead of letting it vanish quietly.
  const togglePin = useMutation({
    mutationFn: () =>
      execution?.pinned_at
        ? executionsApi.unpin(executionId)
        : executionsApi.pin(executionId),
    onSuccess: (result) => {
      toast.success(result.message);
      queryClient.invalidateQueries({ queryKey: ["executions"] });
      queryClient.invalidateQueries({ queryKey: ["execution", executionId] });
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

  // The document is fetched as a blob and opened from a local URL: a new tab
  // cannot send the bearer token, and the file has to survive the tab.
  const openAuditDocument = async () => {
    try {
      const blob = await executionsApi.auditDocument(executionId);
      const url = URL.createObjectURL(
        new Blob([blob], { type: "text/html;charset=utf-8" })
      );
      window.open(url, "_blank", "noopener");
      // Give the tab time to load the blob before releasing it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  // A link that opens the audit document without an account. It is copied rather
  // than shown: the whole point is to paste it into a ticket or an email.
  const share = useMutation({
    mutationFn: () => executionsApi.shareAudit(executionId),
    onSuccess: async (result) => {
      try {
        await navigator.clipboard.writeText(result.data.url);
        toast.success(`Lien copié — valable ${result.data.days} jours`);
      } catch {
        // The clipboard can be blocked by the browser; the URL is still usable
        // from the toast rather than lost.
        toast.success(result.data.url);
      }
      // The page now knows a live link exists, so it can offer to revoke it.
      queryClient.invalidateQueries({ queryKey: ["execution", executionId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const revoke = useMutation({
    mutationFn: () => executionsApi.revokeAudit(executionId),
    onSuccess: () => {
      setConfirmRevoke(false);
      toast.success("Lien révoqué — toute URL déjà envoyée répond 404");
      queryClient.invalidateQueries({ queryKey: ["execution", executionId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const cancel = useMutation({
    mutationFn: () => executionsApi.cancel(executionId),
    onSuccess: () => {
      toast.success("Exécution annulée");
      queryClient.invalidateQueries({ queryKey: ["execution", executionId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  // A purged run or an id from another workspace answers 404: without this
  // branch the page says "Chargement…" forever (#92).
  if (isError) {
    return (
      <div className="p-10">
        <div className="rounded-none border border-brick/40 bg-brick/10 p-3 text-sm text-brick">
          Impossible de charger cette exécution.
        </div>
      </div>
    );
  }

  if (isLoading || !execution) {
    return <div className="p-10 text-sm text-faint">Chargement…</div>;
  }

  const finished = ["completed", "completed_with_errors", "failed", "cancelled"].includes(execution.status);
  const active = ["pending", "running", "paused"].includes(execution.status);
  const steps = execution.step_results ?? [];
  const logs = execution.logs ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <Link href="/dashboard/executions" className="inline-flex items-center gap-1 text-xs text-faint hover:text-paper">
            <ArrowLeft className="h-3.5 w-3.5" /> Exécutions
          </Link>
          <p className="eyebrow">04 — moteur · exécution #{execution.id}</p>
          <h1 className="mt-2 font-display text-[26px] leading-tight tracking-tight">
            {execution.workflow?.name || `Workflow #${execution.workflow_id}`}
            <span className="ml-2 font-mono text-sm text-faint">#{execution.id}</span>
          </h1>
          <div className="flex items-center gap-2 text-sm text-faint">
            <ExecutionStatus status={execution.status} />
            <span>déclenché par {execution.triggered_by}</span>
            <span>· {formatDuration(execution.duration_ms)}</span>
            <span>· {new Date(execution.created_at).toLocaleString("fr-FR")}</span>
            {live && (
              <span className="inline-flex items-center gap-1 bg-ok/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ok">
                <span className="h-1.5 w-1.5 animate-pulse rounded-none bg-ok" /> en direct
              </span>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="border-rule-strong" onClick={downloadAudit}>
            <Download className="mr-1 h-4 w-4" /> Pack d&apos;audit
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-rule-strong"
            onClick={openAuditDocument}
            title="Le même pack, en document imprimable"
          >
            <FileText className="mr-1 h-4 w-4" /> Document
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-rule-strong"
            onClick={() => share.mutate()}
            disabled={share.isPending}
            title="Copier un lien signé, valable quelques jours, ouvrable sans compte"
          >
            <Link2 className="mr-1 h-4 w-4" /> Partager
          </Button>
          {/* Only when a link is live: a revoke button on a run nobody shared is
              a button that can only do nothing. */}
          {execution.share_active && (
            <Button
              size="sm"
              variant="ghost"
              className={confirmRevoke ? "text-brick" : ""}
              onClick={() => {
                if (!confirmRevoke) {
                  setConfirmRevoke(true);
                  return;
                }
                revoke.mutate();
              }}
              disabled={revoke.isPending}
              title="Invalide toutes les URL de partage déjà émises pour ce run"
            >
              <Link2Off className="mr-1 h-4 w-4" />
              {confirmRevoke ? "Confirmer la révocation" : "Révoquer le lien"}
            </Button>
          )}
          <Link
            href={`/dashboard/executions/${executionId}/compare`}
            className="inline-flex h-8 items-center gap-2 rounded-none border border-rule-strong px-3 text-xs text-paper transition-colors hover:bg-raised"
          >
            <GitCompare className="h-4 w-4" /> Comparer
          </Link>
          {finished && (
            <>
              <Button size="sm" variant="outline" className="border-rule-strong" disabled={retry.isPending} onClick={() => retry.mutate()}>
                <RotateCcw className="mr-1 h-4 w-4" /> Rejouer
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-rule-strong"
                disabled={replay.isPending}
                onClick={() => replay.mutate()}
                title="Rejoue la définition de cette exécution, même si le workflow a changé"
              >
                <History className="mr-1 h-4 w-4" /> Rejeu à l&apos;identique
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-rule-strong"
                disabled={togglePin.isPending}
                onClick={() => togglePin.mutate()}
                title={
                  execution.pinned_at
                    ? "Rend ce run à la purge de rétention"
                    : "Garde ce run : la purge de rétention ne le supprimera pas"
                }
              >
                <Pin className="mr-1 h-4 w-4" />
                {execution.pinned_at ? "Désépingler" : "Épingler"}
              </Button>
            </>
          )}
          {active && (
            <Button size="sm" variant="outline" className="border-rule-strong" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              <XCircle className="mr-1 h-4 w-4" /> Annuler
            </Button>
          )}
        </div>
      </div>

      <RunRibbon steps={steps} />

      {execution.error_message && (
        <div className="rounded-none border border-brick/40 bg-brick/10 p-3 text-sm text-brick">
          {execution.error_message}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-faint">
          Étapes ({steps.length})
        </h2>
        {steps.length === 0 ? (
          <Card className="border-rule bg-surface p-6 text-sm text-faint">
            Aucune étape exécutée.
          </Card>
        ) : (
          <div className="space-y-2">
            {steps.map((result) => (
              <Card key={result.id} id={`step-${result.id}`} className="border-rule bg-surface p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-paper">
                      {result.step?.label || `Step #${result.step_id}`}
                      <span className="ml-2 text-xs text-faint">{result.step?.step_type}</span>
                    </p>
                    <p className="mt-1 text-xs text-faint">
                      {result.attempt_number} tentative(s) · {stepDuration(result)}
                      {result.pass && result.pass > 1 ? ` · ${result.pass} passages (boucle)` : ""}
                    </p>
                  </div>
                  <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLES[result.status] || "bg-raised text-muted"}`}>
                    {result.status}
                  </span>
                </div>

                {result.error_message && (
                  <p className="mt-2 bg-brick/10 px-2 py-1 text-xs text-brick">{result.error_message}</p>
                )}

                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-faint hover:text-paper">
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
        <h2 className="text-xs font-semibold uppercase tracking-wider text-faint">
          Logs ({logs.length})
        </h2>
        <Card className="border-rule bg-surface p-3">
          {logs.length === 0 ? (
            <p className="p-3 text-sm text-faint">Aucun log.</p>
          ) : (
            <ul className="space-y-1 font-mono text-[11px]">
              {logs.map((log) => (
                <li key={log.id} className="flex gap-2">
                  <span className="shrink-0 text-faint">
                    {new Date(log.created_at).toLocaleTimeString("fr-FR")}
                  </span>
                  <span className={`w-12 shrink-0 uppercase ${LOG_STYLES[log.level] || "text-faint"}`}>
                    {log.level}
                  </span>
                  <span className="text-paper">{log.message}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  );
}
