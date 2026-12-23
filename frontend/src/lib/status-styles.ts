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
  pending: "text-muted",
  running: "text-ochre",
  paused: "text-ochre",
  completed: "text-ok",
  completed_with_errors: "text-ochre",
  failed: "text-brick",
  cancelled: "text-faint",
  skipped: "text-faint",
};

/**
 * Ink per status, for the printed stamp (`.stamp`): the status is a solid square
 * and a word, not a filled pill. Kept beside STATUS_STYLES so a new status has
 * one obvious place to be given a colour.
 */
export const STATUS_INK: Record<string, string> = {
  pending: "text-idle",
  running: "text-ochre",
  paused: "text-ochre",
  completed: "text-ok",
  completed_with_errors: "text-ochre",
  failed: "text-brick",
  cancelled: "text-idle",
  skipped: "text-idle",
};

/** Status filter of the executions list: "all" first, then every status. */
export const EXECUTION_FILTERS = ["", ...EXECUTION_STATUSES];
