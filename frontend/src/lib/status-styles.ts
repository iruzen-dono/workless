/**
 * The statuses `executions.status` can take.
 *
 * Mirrors the enum in
 * `backend/database/migrations/2025_06_17_000008_create_executions_table.php`
 * plus `completed_with_errors`, added in `2026_11_27_000001`. The API has no
 * endpoint that publishes this list, so adding a status server-side means
 * adding it here too — `status-styles.test.ts` fails when the two lists drift.
 */
export const EXECUTION_STATUSES = [
  "pending",
  "running",
  "paused",
  "completed",
  "completed_with_errors",
  "failed",
  "cancelled",
] as const;

export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

/**
 * Badge classes. One entry per status, plus `skipped`, which only step results
 * use — the detail page renders execution and step-result badges from the same
 * map, so indexing it with a step status must stay legal.
 */
export const STATUS_STYLES: Record<string, string> = {
  pending: "bg-zinc-800 text-zinc-400",
  running: "bg-blue-950 text-blue-300",
  paused: "bg-amber-950 text-amber-300",
  completed: "bg-emerald-950 text-emerald-300",
  completed_with_errors: "bg-amber-950 text-amber-200",
  failed: "bg-rose-950 text-rose-300",
  cancelled: "bg-zinc-800 text-zinc-500",
  skipped: "bg-zinc-800 text-zinc-500",
};

/** Status filter of the executions list: "all" first, then every status. */
export const EXECUTION_FILTERS = ["", ...EXECUTION_STATUSES];
