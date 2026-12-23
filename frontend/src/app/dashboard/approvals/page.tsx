"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { approvalsApi, type Approval } from "@/lib/api";
import { APPROVAL_LABELS } from "@/lib/status-styles";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import { EmptyState } from "@/components/shell/empty-state";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  ThumbsUp,
  ThumbsDown,
  Loader2,
  Clock,
  TimerOff,
  Ban,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});

  // Pending approvals
  const {
    data: pendingData,
    isLoading: pendingLoading,
    isError: pendingError,
  } = useQuery({
    queryKey: ["approvals", "pending"],
    queryFn: () => approvalsApi.pending(),
    refetchInterval: 10_000,
  });

  // History (all approvals)
  const {
    data: historyData,
    isLoading: historyLoading,
  } = useQuery({
    queryKey: ["approvals", "history"],
    queryFn: () => approvalsApi.list(),
  });

  const respondMutation = useMutation({
    mutationFn: ({
      id,
      decision,
      note,
    }: {
      id: number;
      decision: "approved" | "rejected";
      note?: string;
    }) => approvalsApi.respond(id, decision, note),
    onSuccess: () => {
      toast.success("Decision enregistrée");
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      setNotes({});
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  const pendingApprovals = (pendingData?.data as Approval[]) || [];
  const allApprovals = (historyData?.data as Approval[]) || [];

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      <Masthead
        index="05 — moteur"
        title="Approvals"
        description="Les runs qui attendent une décision humaine avant de continuer."
        meta={
          <>
            <MetaItem label="en attente" value={pendingApprovals.length} />
            <MetaItem label="historique" value={allApprovals.length} />
          </>
        }
      />

      {/* Pending Approvals */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Clock className="h-4 w-4 text-ochre" />
          <h2 className="text-lg font-semibold text-paper">
            Pending Approvals
          </h2>
          {pendingApprovals.length > 0 && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-ochre/12 text-ochre border border-ochre/40">
              {pendingApprovals.length}
            </span>
          )}
        </div>

        {pendingLoading && (
          <div className="flex items-center gap-2 text-faint py-8">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-sm">Chargement des demandes…</span>
          </div>
        )}

        {pendingError && (
          <div className="border border-brick/40 bg-brick/10 p-4 text-sm text-brick">
            Impossible de charger les demandes en attente.
          </div>
        )}

        {!pendingLoading && !pendingError && pendingApprovals.length === 0 && (
          <EmptyState
            label="file d'approbation"
            title="Aucune demande en attente"
            body="Tout est traité. Une demande apparaît ici dès qu'une étape du moteur attend une réponse humaine."
          />
        )}

        {pendingApprovals.map((approval) => (
          <div
            key={approval.id}
            className="rounded-md border border-rule bg-surface mb-3 overflow-hidden"
          >
            <div className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-paper">
                      {approval.step_label || "Approval"}
                    </span>
                    <span className="text-xs text-faint">in</span>
                    <span className="text-sm text-signal-text font-medium">
                      {approval.workflow_name || `Workflow #${approval.workflow_id}`}
                    </span>
                  </div>
                  {approval.message && (
                    <p className="text-sm text-muted mt-1 line-clamp-2">
                      {approval.message}
                    </p>
                  )}
                  {approval.input_snapshot && Object.keys(approval.input_snapshot).length > 0 && (
                    <button
                      onClick={() =>
                        setExpandedId(expandedId === approval.id ? null : approval.id)
                      }
                      className="flex items-center gap-1 text-xs text-faint hover:text-paper mt-2"
                    >
                      {expandedId === approval.id ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                      Input Snapshot
                    </button>
                  )}
                  {expandedId === approval.id && approval.input_snapshot && (
                    <pre className="mt-2 p-3 bg-raised border border-rule-strong text-xs text-paper font-mono overflow-auto max-h-40">
                      {JSON.stringify(approval.input_snapshot, null, 2)}
                    </pre>
                  )}
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  <div className="flex flex-col gap-1.5">
                    <textarea
                      placeholder="Note (optional)..."
                      className="w-40 h-16 rounded-md border border-rule-strong bg-raised px-2 py-1 text-xs text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal resize-none"
                      value={notes[approval.id] || ""}
                      onChange={(e) =>
                        setNotes((prev) => ({
                          ...prev,
                          [approval.id]: e.target.value,
                        }))
                      }
                    />
                    <div className="flex gap-1.5">
                      <Button
                        size="sm"
                        className="flex-1 bg-ok hover:bg-ok text-paper text-xs h-7"
                        onClick={() =>
                          respondMutation.mutate({
                            id: approval.id,
                            decision: "approved",
                            note: notes[approval.id],
                          })
                        }
                        disabled={respondMutation.isPending}
                      >
                        <ThumbsUp className="h-3 w-3 mr-1" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        className="flex-1 bg-brick-deep hover:bg-brick text-paper text-xs h-7"
                        onClick={() =>
                          respondMutation.mutate({
                            id: approval.id,
                            decision: "rejected",
                            note: notes[approval.id],
                          })
                        }
                        disabled={respondMutation.isPending}
                      >
                        <ThumbsDown className="h-3 w-3 mr-1" />
                        Reject
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* History */}
      <section>
        <h2 className="text-lg font-semibold text-paper mb-4">Historique</h2>

        {historyLoading && (
          <div className="flex items-center gap-2 text-faint py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-sm">Chargement de l&apos;historique…</span>
          </div>
        )}

        {!historyLoading && allApprovals.length === 0 && (
          <EmptyState
            compact
            title="Aucun historique"
            body="Les demandes traitées s'archivent ici, avec la décision, la note et l'auteur."
          />
        )}

        {allApprovals.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule">
                  <th className="text-left py-3 px-3 text-faint font-medium">Workflow</th>
                  <th className="text-left py-3 px-3 text-faint font-medium">Step</th>
                  <th className="text-left py-3 px-3 text-faint font-medium">Status</th>
                  <th className="text-left py-3 px-3 text-faint font-medium">Note</th>
                  <th className="text-left py-3 px-3 text-faint font-medium">Date</th>
                </tr>
              </thead>
              <tbody>
                {allApprovals.map((approval) => (
                  <tr
                    key={approval.id}
                    className="border-b border-rule hover:bg-surface/30"
                  >
                    <td className="py-3 px-3 text-paper">
                      {approval.workflow_name || `#${approval.workflow_id}`}
                    </td>
                    <td className="py-3 px-3 text-muted">
                      {approval.step_label || "Approval"}
                    </td>
                    <td className="py-3 px-3">
                      {approval.status === "approved" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-ok bg-ok/10 px-2 py-0.5 border border-ok/40">
                          <ThumbsUp className="h-3 w-3" />
                          {APPROVAL_LABELS.approved}
                        </span>
                      ) : approval.status === "rejected" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-brick bg-brick/10 px-2 py-0.5 border border-brick/40">
                          <ThumbsDown className="h-3 w-3" />
                          {APPROVAL_LABELS.rejected}
                        </span>
                      ) : approval.status === "expired" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-faint bg-surface/40 px-2 py-0.5 border border-rule">
                          <TimerOff className="h-3 w-3" />
                          {APPROVAL_LABELS.expired}
                        </span>
                      ) : approval.status === "cancelled" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-faint bg-surface/40 px-2 py-0.5 border border-rule">
                          <Ban className="h-3 w-3" />
                          {APPROVAL_LABELS.cancelled}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-ochre bg-ochre/8 px-2 py-0.5 rounded-md border border-ochre/40">
                          <Clock className="h-3 w-3" />
                          {APPROVAL_LABELS.pending}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-faint max-w-[200px] truncate">
                      {approval.note || "—"}
                    </td>
                    <td className="py-3 px-3 text-faint">
                      {approval.responded_at
                        ? new Date(approval.responded_at).toLocaleDateString()
                        : new Date(approval.requested_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
