/**
 * One duration formatter for every screen.
 *
 * It used to be copied three times (executions list, run detail, analytics)
 * and stopped at minutes: a run paused 72 h on an approval gate read
 * "6787 min 13 s". Hours and days now come first, and the copy is gone.
 */
export function formatDuration(ms: number | null | undefined): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;

  const totalSeconds = Math.round(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;

  return `${minutes} min ${seconds} s`;
}
