import type { ReactNode } from "react";
import { statusInk, statusLabel } from "../lib/format";

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={`pill ${statusInk(status)}`} data-status={status}>
      {statusLabel(status)}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  actions,
  children,
}: {
  eyebrow: string;
  title: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1 style={{ fontSize: 31, marginTop: 4, letterSpacing: "-0.02em", lineHeight: 1.1 }}>{title}</h1>
        </div>
        {actions && <div style={{ display: "flex", gap: 8, alignItems: "center" }}>{actions}</div>}
      </div>
      {children && <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 6 }}>{children}</div>}
    </div>
  );
}

export function ErrorCard({ message }: { message: string }) {
  return (
    <div
      className="card"
      style={{
        padding: 14,
        color: "var(--brick)",
        borderColor: "rgba(161, 56, 46, 0.35)",
        background: "var(--brick-soft)",
        fontSize: 12.5,
      }}
      role="alert"
    >
      {message}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div style={{ padding: "26px 18px", color: "var(--faint)", fontSize: 12.5, textAlign: "center" }}>
      {children}
    </div>
  );
}
