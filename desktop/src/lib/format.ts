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
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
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

export function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

/** True when the run will not change any more. Matches the API's terminal set. */
export function isTerminal(status: string): boolean {
  return ["completed", "completed_with_errors", "failed", "cancelled"].includes(status);
}
