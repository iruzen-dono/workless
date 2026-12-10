"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, History, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { workflowsApi } from "@/lib/api";
import type {
  WorkflowDiffFieldChange,
  WorkflowVersionDiff,
  WorkflowVersionRow,
} from "@/types";

function when(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

function summaryLine(summary: WorkflowVersionDiff["summary"]): string {
  const parts: string[] = [];
  if (summary.steps_added) parts.push(`+${summary.steps_added} étape${summary.steps_added > 1 ? "s" : ""}`);
  if (summary.steps_removed) parts.push(`−${summary.steps_removed} étape${summary.steps_removed > 1 ? "s" : ""}`);
  if (summary.steps_changed) parts.push(`${summary.steps_changed} modifiée${summary.steps_changed > 1 ? "s" : ""}`);
  if (summary.connections_added) parts.push(`+${summary.connections_added} lien${summary.connections_added > 1 ? "s" : ""}`);
  if (summary.connections_removed) parts.push(`−${summary.connections_removed} lien${summary.connections_removed > 1 ? "s" : ""}`);
  return parts.length > 0 ? parts.join(" · ") : "aucune différence";
}

function StepHead({
  sign,
  tone,
  step,
}: {
  sign: string;
  tone: string;
  step: { id: number; label: string | null; step_type: string | null };
}) {
  return (
    <li className="flex items-baseline gap-2 font-mono text-xs">
      <span className={tone}>{sign}</span>
      <span className="text-paper">{step.label ?? `#${step.id}`}</span>
      <span className="text-faint">{step.step_type ?? "—"}</span>
    </li>
  );
}

function FieldLine({ name, delta }: { name: string; delta: WorkflowDiffFieldChange }) {
  return (
    <div className="flex flex-wrap items-baseline gap-1 font-mono text-xs">
      <span className="text-faint">{name}</span>
      <span className="text-brick">{formatValue(delta.from)}</span>
      <span className="text-faint">→</span>
      <span className="text-ok">{formatValue(delta.to)}</span>
    </div>
  );
}

function DiffPanel({ diff }: { diff: WorkflowVersionDiff }) {
  const { summary, steps, connections } = diff;
  const total =
    summary.steps_added +
    summary.steps_removed +
    summary.steps_changed +
    summary.connections_added +
    summary.connections_removed;

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-rule px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-paper">
            Diff v{diff.from.version_number} → v{diff.to.version_number}
          </h2>
          <span className="font-mono text-xs text-faint">{summaryLine(summary)}</span>
        </div>
        <p className="mt-1 text-xs text-faint">
          Les positions ne comptent pas : déplacer un nœud ne change pas ce que le run fait.
        </p>
      </div>

      {total === 0 ? (
        <p className="px-4 py-6 text-sm text-faint">
          Ces deux versions ont la même définition — l&apos;écart est ailleurs (exécution, donnée
          d&apos;entrée, intégration).
        </p>
      ) : (
        <div className="divide-y divide-rule">
          {steps.changed.length > 0 && (
            <section className="px-4 py-3">
              <h3 className="text-xs uppercase tracking-wide text-faint">Étapes modifiées</h3>
              <ul className="mt-2 space-y-3">
                {steps.changed.map((step) => (
                  <li key={step.id} className="space-y-1">
                    <div className="text-sm text-paper">{step.label ?? `#${step.id}`}</div>
                    {Object.entries(step.fields).map(([field, change]) =>
                      field === "config" ? (
                        Object.entries(change as Record<string, WorkflowDiffFieldChange>).map(
                          ([key, delta]) => (
                            <FieldLine key={`config.${key}`} name={`config.${key}`} delta={delta} />
                          )
                        )
                      ) : (
                        <FieldLine key={field} name={field} delta={change as WorkflowDiffFieldChange} />
                      )
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {steps.added.length > 0 && (
            <section className="px-4 py-3">
              <h3 className="text-xs uppercase tracking-wide text-faint">Étapes ajoutées</h3>
              <ul className="mt-2 space-y-1">
                {steps.added.map((step) => (
                  <StepHead key={step.id} sign="+" tone="text-ok" step={step} />
                ))}
              </ul>
            </section>
          )}

          {steps.removed.length > 0 && (
            <section className="px-4 py-3">
              <h3 className="text-xs uppercase tracking-wide text-faint">Étapes retirées</h3>
              <ul className="mt-2 space-y-1">
                {steps.removed.map((step) => (
                  <StepHead key={step.id} sign="−" tone="text-brick" step={step} />
                ))}
              </ul>
            </section>
          )}

          {(connections.added.length > 0 || connections.removed.length > 0) && (
            <section className="px-4 py-3">
              <h3 className="text-xs uppercase tracking-wide text-faint">Liens</h3>
              <ul className="mt-2 space-y-1 font-mono text-xs">
                {connections.added.map((link) => (
                  <li key={`in-${link.from_step_id}-${link.to_step_id}`} className="text-ok">
                    + #{link.from_step_id} → #{link.to_step_id}
                  </li>
                ))}
                {connections.removed.map((link) => (
                  <li key={`out-${link.from_step_id}-${link.to_step_id}`} className="text-brick">
                    − #{link.from_step_id} → #{link.to_step_id}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}

function VersionRow({
  version,
  position,
  onToggle,
  onRestore,
  restoring,
}: {
  version: WorkflowVersionRow;
  position: number | null;
  onToggle: (version: WorkflowVersionRow) => void;
  onRestore: (version: WorkflowVersionRow) => void;
  restoring: boolean;
}) {
  const selected = position !== null;

  return (
    <tr
      onClick={() => onToggle(version)}
      className={`cursor-pointer border-b border-rule last:border-0 transition-colors hover:bg-raised/40 ${
        selected ? "bg-surface" : ""
      }`}
    >
      <td className={`px-4 py-3 ${selected ? "border-l-2 border-signal" : "border-l-2 border-transparent"}`}>
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-medium text-paper">v{version.version_number}</span>
          {selected && (
            <span className="border border-signal px-1 font-mono text-[10px] text-signal-text">
              {position === 0 ? "A" : "B"}
            </span>
          )}
          {version.is_current && (
            <span className="bg-ok/15 px-1.5 py-0.5 text-xs text-ok">actuelle</span>
          )}
        </div>
        <div className="text-xs text-faint">{when(version.created_at)}</div>
      </td>
      <td className="px-4 py-3 text-sm text-paper">
        {version.steps} étape{version.steps > 1 ? "s" : ""}
        <span className="text-xs text-faint">
          {" "}
          · {version.connections} lien{version.connections > 1 ? "s" : ""}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-paper">
        {version.executions_count > 0 ? (
          <>
            {version.executions_count} exécution{version.executions_count > 1 ? "s" : ""}
          </>
        ) : (
          <span className="text-faint">jamais exécutée</span>
        )}
      </td>
      <td className="px-4 py-3 text-right">
        <button
          type="button"
          disabled={version.is_current || restoring}
          onClick={(event) => {
            event.stopPropagation();
            onRestore(version);
          }}
          className="inline-flex items-center gap-1.5 border border-rule-strong px-2.5 py-1 text-xs text-paper transition-colors hover:bg-raised disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restaurer
        </button>
      </td>
    </tr>
  );
}

export default function WorkflowHistoryPage() {
  const params = useParams<{ id: string }>();
  const workflowId = Number(params.id);
  const queryClient = useQueryClient();
  const search = useSearchParams();

  // The comparison page links here with the two pinned versions of the runs it
  // is showing: arriving with them already selected is the whole point of the
  // link, so a URL that names them is honoured instead of ignored.
  const [selected, setSelected] = useState<number[]>(() => {
    const ids = [Number(search.get("from")), Number(search.get("to"))];

    return [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))];
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["workflow-versions", workflowId],
    queryFn: () => workflowsApi.versions(workflowId),
    enabled: Number.isFinite(workflowId),
  });

  const restore = useMutation({
    mutationFn: (versionId: number) => workflowsApi.restoreVersion(workflowId, versionId),
    onSuccess: (result) => {
      toast.success(
        `v${result.data.restored_from} restaurée en v${result.data.version} — l'historique est conservé.`
      );
      setSelected([]);
      queryClient.invalidateQueries({ queryKey: ["workflow-versions", workflowId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const versions = data?.data ?? [];

  // Two versions at most, oldest → newest: a diff reads forward.
  const pair = selected
    .map((id) => versions.find((version) => version.id === id))
    .filter((version): version is WorkflowVersionRow => Boolean(version))
    .sort((a, b) => a.version_number - b.version_number);

  const diff = useQuery({
    queryKey: ["workflow-version-diff", workflowId, pair[0]?.id, pair[1]?.id],
    queryFn: () => workflowsApi.versionDiff(workflowId, pair[0].id, pair[1].id),
    enabled: pair.length === 2,
  });

  function toggle(version: WorkflowVersionRow) {
    setSelected((current) => {
      if (current.includes(version.id)) {
        return current.filter((id) => id !== version.id);
      }

      // A third click drops the oldest choice: comparing three things at once is
      // a different feature, and pretending otherwise would confuse the list.
      return [...current, version.id].slice(-2);
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <Link
          href={`/dashboard/workflows/${workflowId}`}
          className="inline-flex items-center text-sm text-faint hover:text-paper"
        >
          <ArrowLeft className="mr-1 h-4 w-4" /> Retour au workflow
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold text-paper">
          <History className="h-5 w-5 text-signal-text" />
          Historique des versions
        </h1>
        <p className="mt-1 text-sm text-faint">
          Une version est créée à chaque changement réel du graphe — pas quand on déplace un nœud.
          Restaurer ne réécrit rien : l&apos;ancienne définition redevient la version courante et
          une nouvelle version est créée. Cliquez deux versions pour voir ce qui a changé.
        </p>
      </div>

      {pair.length === 2 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-faint">
              v{pair[0].version_number} → v{pair[1].version_number}
            </span>
            <button
              type="button"
              onClick={() => setSelected([])}
              className="text-xs text-faint underline-offset-2 hover:text-paper hover:underline"
            >
              Effacer la sélection
            </button>
          </div>

          {diff.isFetching && <Card className="p-6 text-sm text-faint">Lecture du diff…</Card>}
          {diff.error && (
            <Card className="p-6 text-sm text-brick">{(diff.error as Error).message}</Card>
          )}
          {diff.data && <DiffPanel diff={diff.data.data} />}
        </div>
      )}

      {isLoading && <Card className="p-8 text-center text-faint">Chargement…</Card>}

      {error && <Card className="p-6 text-sm text-brick">{(error as Error).message}</Card>}

      {!isLoading && !error && versions.length === 0 && (
        <Card className="p-8 text-center text-faint">
          Aucune version : déployez ou exécutez ce workflow une fois pour l&apos;épingler.
        </Card>
      )}

      {versions.length > 0 && (
        <Card className="overflow-hidden">
          <table className="w-full text-left">
            <thead className="border-b border-rule bg-surface text-xs uppercase tracking-wide text-faint">
              <tr>
                <th className="px-4 py-2 font-medium">Version</th>
                <th className="px-4 py-2 font-medium">Contenu</th>
                <th className="px-4 py-2 font-medium">Exécutions</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {versions.map((version) => (
                <VersionRow
                  key={version.id}
                  version={version}
                  position={selected.includes(version.id) ? selected.indexOf(version.id) : null}
                  onToggle={toggle}
                  restoring={restore.isPending}
                  onRestore={(target) => {
                    const ok = window.confirm(
                      `Restaurer la version ${target.version_number} ?\n\n` +
                        `Le graphe actuel sera remplacé par celui de cette version, et une nouvelle version sera créée. L'historique n'est pas effacé.`
                    );
                    if (ok) restore.mutate(target.id);
                  }}
                />
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
