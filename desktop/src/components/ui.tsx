import type { ReactNode } from "react";
import { statusInk, statusLabel } from "../lib/format";

export function StatusPill({ status }: { status: string }) {
  return <span className={`pill ${statusInk(status)}`}>{statusLabel(status)}</span>;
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
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1 style={{ fontSize: 21, fontWeight: 600, letterSpacing: "-0.01em", marginTop: 2 }}>{title}</h1>
        </div>
        {actions && <div style={{ display: "flex", gap: 8, alignItems: "center" }}>{actions}</div>}
      </div>
      {children && <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 4 }}>{children}</div>}
    </div>
  );
}

export function ErrorCard({ message }: { message: string }) {
  return (
    <div
      className="card"
      style={{ padding: 14, color: "var(--brick)", borderColor: "var(--brick)", fontSize: 12 }}
      role="alert"
    >
      {message}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div style={{ padding: 18, color: "var(--faint)", fontSize: 12 }}>{children}</div>;
}
