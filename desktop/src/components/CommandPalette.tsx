import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

const DESTINATIONS = [
  { to: "/", label: "Cockpit", hint: "santé, runs récents, approbations" },
  { to: "/workflows", label: "Workflows", hint: "liste, détail, versions, builder" },
  { to: "/runs", label: "Exécutions", hint: "tous les runs, filtres" },
  { to: "/approvals", label: "Approbations", hint: "demandes en attente" },
  { to: "/assistant", label: "Assistant", hint: "poser une question, lancer une action" },
  { to: "/schedules", label: "Schedules", hint: "cron, actifs, prochains tirs" },
  { to: "/queue", label: "Queue", hint: "files, jobs en échec" },
  { to: "/analytics", label: "Analytics", hint: "taux de succès, durées" },
  { to: "/integrations", label: "Intégrations", hint: "identifiants connectés" },
  { to: "/keys", label: "Clés API", hint: "créer, révoquer, faire tourner" },
  { to: "/settings", label: "Instance", hint: "URL de l'instance, session" },
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const results = useMemo(() => {
    const q = norm(query.trim());
    if (q === "") return DESTINATIONS;
    return DESTINATIONS.filter((d) => norm(`${d.label} ${d.hint}`).includes(q));
  }, [query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  const go = (to: string) => {
    navigate(to);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="Palette de commandes"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(27, 26, 21, 0.42)",
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        paddingTop: "12vh",
        zIndex: 100,
      }}
    >
      <div
        className="card-raised"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 520, maxWidth: "90vw", boxShadow: "0 18px 48px rgba(0,0,0,0.25)" }}
      >
        <div style={{ padding: 10, borderBottom: "1px solid var(--rule)" }}>
          <input
            ref={inputRef}
            className="input"
            placeholder="Aller à… (workflows, runs, approbations, queue)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(c + 1, results.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(c - 1, 0));
              }
              if (e.key === "Enter" && results[cursor]) {
                e.preventDefault();
                go(results[cursor].to);
              }
            }}
          />
        </div>
        <div style={{ maxHeight: 320, overflowY: "auto" }}>
          {results.length === 0 && (
            <div style={{ padding: 14, color: "var(--faint)", fontSize: 12 }}>Aucune destination.</div>
          )}
          {results.map((d, i) => (
            <button
              key={d.to}
              onMouseEnter={() => setCursor(i)}
              onClick={() => go(d.to)}
              style={{
                display: "flex",
                width: "100%",
                justifyContent: "space-between",
                gap: 12,
                padding: "9px 12px",
                background: i === cursor ? "var(--signal-soft)" : "transparent",
                border: 0,
                borderBottom: "1px solid var(--rule)",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <span style={{ fontSize: 13 }}>{d.label}</span>
              <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
                {d.hint}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
