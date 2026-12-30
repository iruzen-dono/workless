import type { ReactNode } from "react";

/**
 * An empty page is still a page: it says what is missing, why that is not a
 * problem, and what to do next. It borrows the masthead's shape — an index
 * label, a serif line, one sentence, one action — and no colour at all, because
 * "nothing here" is not a state that needs a signal ink.
 */
export function EmptyState({
  label,
  title,
  body,
  action,
  compact = false,
  bare = false,
}: {
  label?: string;
  title: string;
  body?: string;
  action?: ReactNode;
  compact?: boolean;
  /** Dans une Card déjà bordée : pas de second cadre, pas de second fond. */
  bare?: boolean;
}) {
  return (
    <div
      className={
        (bare ? "text-center " : "rounded-lg border border-rule bg-surface text-center ") +
        (compact ? "px-6 py-8" : "px-8 py-12")
      }
    >
      {label ? <p className="eyebrow">{label}</p> : null}
      <h3 className="mt-2 font-display text-[19px] leading-snug tracking-tight text-paper">
        {title}
      </h3>
      {body ? (
        <p className="mx-auto mt-2 max-w-[46ch] text-[13px] leading-relaxed text-muted">
          {body}
        </p>
      ) : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}
