import { useEffect, useRef } from "react";
import { approvalsApi, executionsApi } from "../lib/api";
import { notify } from "../lib/notify";

/**
 * Mounted in the shell: every 30 s it looks at the recent runs and the pending
 * approvals, and sends a native notification for what is new since the last
 * look. The first look only seeds the seen sets — opening the app must not
 * replay yesterday's failures.
 */
export function NoticeWatcher() {
  const seenFailures = useRef<Set<number>>(new Set());
  const seenApprovals = useRef<Set<number>>(new Set());
  const seeded = useRef(false);

  useEffect(() => {
    let stopped = false;

    const tick = async () => {
      try {
        const runs = await executionsApi.all({ per_page: "8" });
        if (stopped) return;

        for (const r of runs.data ?? []) {
          if (r.status !== "failed" || seenFailures.current.has(r.id)) continue;
          seenFailures.current.add(r.id);
          if (seeded.current) {
            void notify(
              "Run en échec",
              `${r.workflow?.name ?? `#${r.workflow_id}`} — exécution #${r.id}`
            );
          }
        }

        const pending = await approvalsApi.pending();
        if (stopped) return;

        for (const a of pending.data ?? []) {
          if (seenApprovals.current.has(a.id)) continue;
          seenApprovals.current.add(a.id);
          if (seeded.current) {
            void notify(
              "Approbation en attente",
              `${a.workflow_name ?? `workflow #${a.workflow_id}`} — #${a.id}`
            );
          }
        }

        seeded.current = true;
      } catch {
        // a network blip is not worth a notice — the next tick retries
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 30_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
