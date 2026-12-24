/** Display helpers shared by every screen. */

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const s = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
}

export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;

  // Hours and days, like the web's formatDuration: a run paused 72 h on an
  // approval gate used to read "4320 min 0 s".
  const totalSeconds = Math.round(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;

  return `${minutes} min ${seconds} s`;
}

export type Ink = "ok" | "brick" | "ochre" | "signal" | "idle";

/** The colour class for a run status. Matches ExecutionStatus on the web. */
export function statusInk(status: string): Ink {
  switch (status) {
    case "completed":
      return "ok";
    case "completed_with_errors":
    case "paused":
    case "pending_approval":
      return "ochre";
    case "failed":
      return "brick";
    case "running":
    case "pending":
      return "signal";
    default:
      return "idle";
  }
}

/**
 * French words for the statuses the API returns in English — the same words
 * the web client prints (STATUS_LABELS in frontend/src/lib/status-styles.ts).
 * The fallback keeps an unknown status readable.
 */
const STATUS_LABELS: Record<string, string> = {
  pending: "en attente",
  running: "en cours",
  paused: "en pause",
  completed: "terminé",
  completed_with_errors: "terminé avec erreurs",
  failed: "échec",
  cancelled: "annulé",
  skipped: "ignoré",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

/** Workflow states: the words the Workflows page uses, for the places that print them raw. */
const WORKFLOW_STATUS_LABELS: Record<string, string> = {
  draft: "brouillon",
  active: "actif",
  paused: "en pause",
  archived: "archivé",
};

export function workflowStatusLabel(status: string): string {
  return WORKFLOW_STATUS_LABELS[status] ?? status;
}

/** True when the run will not change any more. Matches the API's terminal set. */
export function isTerminal(status: string): boolean {
  return ["completed", "completed_with_errors", "failed", "cancelled"].includes(status);
}
