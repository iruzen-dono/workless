import { STATUS_INK, STATUS_LABELS } from "@/lib/status-styles";

/**
 * A status as ink on paper: a 6px dot and the word. No pill, no fill, no icon
 * — colour helps, the word carries it (the client is French; the API enum is
 * not).
 */
export function ExecutionStatus({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  return (
    <span className={["stamp", STATUS_INK[status] ?? "text-muted"].join(" ")} data-status={status}>
      {label ?? STATUS_LABELS[status] ?? status.replace(/_/g, " ")}
    </span>
  );
}
