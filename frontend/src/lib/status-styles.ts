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
 * Ink per status, for `.stamp`: a 6px dot and a word, not a filled pill.
 * Kept beside STATUS_STYLES so a new status has one obvious place to be given
 * a colour.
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

/**
 * The word printed beside the dot, and the one the filter buttons read.
 *
 * The client is French-only while the API answers its enum in English; without
 * this map the ledger printed "completed with errors" in the middle of a French
 * sentence. `skipped` only exists on step results.
 */
export const STATUS_LABELS: Record<string, string> = {
  pending: "en attente",
  running: "en cours",
  paused: "en pause",
  completed: "terminé",
  completed_with_errors: "terminé avec erreurs",
  failed: "échec",
  cancelled: "annulé",
  skipped: "ignoré",
};

/** Status filter of the executions list: "all" first, then every status. */
export const EXECUTION_FILTERS = ["", ...EXECUTION_STATUSES];

/**
 * Les statuts d'une demande d'approbation (`approval_requests.status`),
 * miroir de l'enum côté API. Même règle que les exécutions : un statut sans
 * label se voit tout de suite (`status-styles.test.ts`).
 */
export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "expired", "cancelled"] as const;

export const APPROVAL_LABELS: Record<string, string> = {
  pending: "en attente",
  approved: "approuvée",
  rejected: "rejetée",
  expired: "expirée",
  cancelled: "annulée",
};
