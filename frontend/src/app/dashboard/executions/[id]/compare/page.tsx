"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, GitCompare } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ApiError, executionsApi } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { STATUS_LABELS, STATUS_STYLES } from "@/lib/status-styles";
import type {
  ComparisonFieldChange,
  ComparisonPayload,
  ComparisonPayloadPair,
  ComparisonStep,
  ComparisonSummary,
} from "@/types";


function Side({ label, side }: { label: string; side: ComparisonSummary }) {
  return (
    <div className="rounded-md border border-rule bg-surface/40 p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-xs uppercase tracking-wide text-faint">{label}</span>
        <Link href={`/dashboard/executions/${side.id}`} className="text-xs text-muted hover:text-paper">
          #{side.id}
        </Link>
      </div>
      <p className={`mt-1 text-lg font-medium ${STATUS_STYLES[side.status] ?? "text-paper"}`}>
        {STATUS_LABELS[side.status] ?? side.status.replace(/_/g, " ")}
      </p>
      <dl className="mt-3 space-y-1 text-xs text-faint">
        <div className="flex justify-between gap-3">
          <dt>duration</dt>
          <dd className="text-paper">{formatDuration(side.duration_ms)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>trigger</dt>
          <dd className="text-paper">{side.triggered_by ?? "—"}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>definition</dt>
          <dd className="text-paper">{side.version_number ? `v${side.version_number}` : "—"}</dd>
        </div>
      </dl>
      {side.error_message && (
        <p className="mt-3 line-clamp-3 text-xs text-brick">{side.error_message}</p>
      )}
    </div>
  );
}

function Payload({ side, payload }: { side: ComparisonSummary; payload: ComparisonPayload }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs text-faint">
        <span>#{side.id}</span>
        {payload.truncated && <span className="text-ochre">tronqué</span>}
      </div>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all border border-rule bg-ink/60 p-2 font-mono text-[11px] leading-relaxed text-paper">
        {payload.json ?? "—"}
      </pre>
    </div>
  );
}

/**
 * What moved, one line per leaf.
 *
 * Two 40-key objects side by side are two blobs to eyeball; the question at 2am
 * is "which field changed". The engine flattens both payloads and sends the
 * leaves that differ, each value already reduced to one readable scalar.
 */
function FieldChanges({ changes }: { changes: ComparisonPayloadPair["changes"] }) {
  if (!changes || changes.items.length === 0) {
    return null;
  }

  return (
    <div className="mt-2 border border-rule">
      <div className="flex items-baseline justify-between border-b border-rule bg-surface px-2 py-1 text-xs uppercase tracking-wide text-faint">
        <span>Champs qui diffèrent</span>
        {changes.truncated && <span className="text-ochre">liste tronquée</span>}
      </div>
      <table className="w-full text-left">
        <tbody>
          {changes.items.map((change: ComparisonFieldChange) => (
            <tr key={change.path} className="border-b border-rule align-top last:border-0">
              <td className="w-4 px-2 py-1 text-center font-mono text-[11px] text-ochre">
                {change.kind === "added" ? "+" : change.kind === "removed" ? "−" : "~"}
              </td>
              <td
                className="max-w-[16rem] truncate px-2 py-1 font-mono text-[11px] text-muted"
                title={change.path}
              >
                {change.path}
              </td>
              <td className="px-2 py-1 font-mono text-[11px] text-brick">
                {change.left ?? <span className="text-faint">absent</span>}
              </td>
              <td className="px-2 py-1 font-mono text-[11px] text-paper">
                {change.right ?? <span className="text-faint">absent</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StepRow({
  step,
  divergent,
  left,
  right,
}: {
  step: ComparisonStep;
  divergent: boolean;
  left: ComparisonSummary;
  right: ComparisonSummary;
}) {
  const [open, setOpen] = useState(false);
  const hasPayload = step.input !== null || step.output !== null;

  return (
    <>
      <tr
        onClick={() => hasPayload && setOpen((value) => !value)}
        className={`border-b border-rule last:border-0 ${divergent ? "bg-ochre/15/20" : ""} ${
          hasPayload ? "cursor-pointer hover:bg-raised/40" : ""
        }`}
      >
      <td className="px-4 py-2.5">
        <div className="text-sm text-paper">{step.label ?? `step #${step.step_id}`}</div>
        <div className="text-xs text-faint">{step.step_type ?? "—"}</div>
      </td>
      <td className={`px-4 py-2.5 text-sm ${STATUS_STYLES[step.left.status ?? ""] ?? "text-faint"}`}>
        {step.left.status ? (STATUS_LABELS[step.left.status] ?? step.left.status) : "non atteinte"}
        {step.left.attempts !== null && step.left.attempts > 1 && (
          <span className="ml-1 text-xs text-faint">×{step.left.attempts}</span>
        )}
      </td>
      <td className={`px-4 py-2.5 text-sm ${STATUS_STYLES[step.right.status ?? ""] ?? "text-faint"}`}>
        {step.right.status ? (STATUS_LABELS[step.right.status] ?? step.right.status) : "non atteinte"}
        {step.right.attempts !== null && step.right.attempts > 1 && (
          <span className="ml-1 text-xs text-faint">×{step.right.attempts}</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-xs text-muted">{formatDuration(step.left.duration_ms)}</td>
      <td className="px-4 py-2.5 text-xs text-muted">{formatDuration(step.right.duration_ms)}</td>
      <td className="px-4 py-2.5 font-mono text-xs">
        {hasPayload ? (
          <span className="text-ochre">
            {step.input !== null && "entrée ≠"}
            {step.input !== null && step.output !== null && " · "}
            {step.output !== null && "sortie ≠"}
          </span>
        ) : (
          <span className="text-faint">same</span>
        )}
      </td>
    </tr>
    {open && hasPayload && (
      <tr className="border-b border-rule bg-surface/30 last:border-0">
        <td colSpan={6} className="px-4 py-3">
          <div className="space-y-3">
            {step.input !== null && (
              <div>
                <h4 className="mb-1 text-xs uppercase tracking-wide text-faint">Entrée</h4>
                <div className="grid gap-3 md:grid-cols-2">
                  <Payload side={left} payload={step.input.left} />
                  <Payload side={right} payload={step.input.right} />
                </div>
                <FieldChanges changes={step.input.changes} />
              </div>
            )}
            {step.output !== null && (
              <div>
                <h4 className="mb-1 text-xs uppercase tracking-wide text-faint">Sortie</h4>
                <div className="grid gap-3 md:grid-cols-2">
                  <Payload side={left} payload={step.output.left} />
                  <Payload side={right} payload={step.output.right} />
                </div>
                <FieldChanges changes={step.output.changes} />
              </div>
            )}
          </div>
        </td>
      </tr>
    )}
    </>
  );
}

export default function CompareExecutionsPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const executionId = Number(params.id);
  const withId = search.get("with") ? Number(search.get("with")) : undefined;

  const { data, isLoading, error } = useQuery({
    queryKey: ["execution-compare", executionId, withId],
    queryFn: () => executionsApi.compare(executionId, withId),
    enabled: Number.isFinite(executionId),
  });

  const comparison = data?.data;

  // A 422 with this phrase is not a failure: there is simply nothing to compare
  // with yet. Shown as a sentence instead of the API's English instruction.
  const noOtherRun =
    error instanceof ApiError &&
    error.status === 422 &&
    /No other successful execution/.test(error.message);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <Link
            href={`/dashboard/executions/${executionId}`}
            className="inline-flex items-center text-sm text-faint hover:text-paper"
          >
            <ArrowLeft className="mr-1 h-4 w-4" /> Retour à l&apos;exécution
          </Link>
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold text-paper">
            <GitCompare className="h-5 w-5 text-signal-text" />
            Comparaison
          </h1>
        </div>
      </div>

      {isLoading && <Card className="p-8 text-center text-faint">Chargement…</Card>}

      {error && (
        <Card className="p-6 text-sm text-brick">
          {noOtherRun
            ? "Aucune autre exécution réussie de ce workflow à comparer pour l'instant — relancez-le, puis revenez ici."
            : (error as Error).message}
        </Card>
      )}

      {comparison && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Side label="Exécution courante" side={comparison.left} />
            <Side label="Comparée à" side={comparison.right} />
          </div>

          {!comparison.same_definition && (
            <div className="space-y-2 rounded-md border border-ochre/40 bg-ochre/10 p-3 text-sm text-ochre">
              <p>
                Le workflow a changé entre les deux exécutions : les définitions diffèrent, la
                comparaison porte sur les étapes encore présentes.
              </p>
              {comparison.left.workflow_version_id && comparison.right.workflow_version_id && (
                <Link
                  href={`/dashboard/workflows/${comparison.left.workflow_id}/history?from=${comparison.left.workflow_version_id}&to=${comparison.right.workflow_version_id}`}
                  className="inline-flex items-center gap-1.5 border border-ochre/40 px-2.5 py-1 text-xs text-ochre hover:bg-ochre/10"
                >
                  <GitCompare className="h-3.5 w-3.5" />
                  Qu&apos;est-ce qui a changé dans la définition ?
                </Link>
              )}
            </div>
          )}

          {comparison.first_divergence ? (
            <div className="rounded-md border border-ochre/40 bg-ochre/10 p-3 text-sm text-ochre">
              Première divergence à l&apos;étape{" "}
              <span className="font-medium">{comparison.first_divergence.label ?? comparison.first_divergence.step_id}</span>{" "}
              — {comparison.first_divergence.left_status ? (STATUS_LABELS[comparison.first_divergence.left_status] ?? comparison.first_divergence.left_status) : "non atteinte"} ici,{" "}
              {comparison.first_divergence.right_status ? (STATUS_LABELS[comparison.first_divergence.right_status] ?? comparison.first_divergence.right_status) : "non atteinte"} dans l&apos;autre.
            </div>
          ) : (
            <div className="rounded-md border border-ok/40 bg-ok/10 p-3 text-sm text-ok">
              Aucune divergence de statut : les deux exécutions se sont comportées pareil.
            </div>
          )}

          <Card className="overflow-hidden">
            <table className="w-full text-left">
              <thead className="border-b border-rule bg-surface text-xs uppercase tracking-wide text-faint">
                <tr>
                  <th className="px-4 py-2 font-medium">Étape</th>
                  <th className="px-4 py-2 font-medium">Ici</th>
                  <th className="px-4 py-2 font-medium">L&apos;autre</th>
                  <th className="px-4 py-2 font-medium">Durée</th>
                  <th className="px-4 py-2 font-medium">Durée</th>
                  <th className="px-4 py-2 font-medium">Données</th>
                </tr>
              </thead>
              <tbody>
                {comparison.steps.map((step) => (
                  <StepRow
                    key={step.step_id}
                    step={step}
                    left={comparison.left}
                    right={comparison.right}
                    divergent={comparison.first_divergence?.step_id === step.step_id}
                  />
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
