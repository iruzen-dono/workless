import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { motion } from "motion/react";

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
    <motion.div
      role="dialog"
      aria-label="Palette de commandes"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(25, 23, 17, 0.45)",
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        paddingTop: "14vh",
        zIndex: 100,
      }}
    >
      <motion.div
        className="card-raised"
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: -6, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4, scale: 0.99 }}
        transition={{ duration: 0.16, ease: [0.2, 0.7, 0.2, 1] }}
        style={{
          width: 560,
          maxWidth: "90vw",
          borderRadius: "var(--r-lg)",
          boxShadow: "var(--shadow-pop)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "0 16px",
            borderBottom: "1px solid var(--rule)",
          }}
        >
          <Search size={16} color="var(--faint)" />
          <input
            ref={inputRef}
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
            style={{
              flex: 1,
              height: 52,
              border: 0,
              outline: 0,
              background: "transparent",
              fontSize: 15,
              color: "var(--paper)",
            }}
          />
          <kbd>esc</kbd>
        </div>

        <div style={{ maxHeight: 340, overflowY: "auto", padding: 6 }}>
          {results.length === 0 && (
            <div style={{ padding: "22px 12px", color: "var(--faint)", fontSize: 12.5, textAlign: "center" }}>
              Aucune destination.
            </div>
          )}
          {results.map((d, i) => (
            <button
              key={d.to}
              onMouseEnter={() => setCursor(i)}
              onClick={() => go(d.to)}
              style={{
                display: "flex",
                width: "100%",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "9px 10px",
                background: i === cursor ? "var(--signal-soft)" : "transparent",
                border: 0,
                borderRadius: "var(--r-sm)",
                cursor: "pointer",
                textAlign: "left",
                color: i === cursor ? "var(--signal)" : "var(--paper)",
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: i === cursor ? 600 : 500 }}>{d.label}</span>
              <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
                {d.hint}
              </span>
            </button>
          ))}
        </div>

        <div
          style={{
            borderTop: "1px solid var(--rule)",
            padding: "8px 14px",
            display: "flex",
            gap: 16,
            color: "var(--faint)",
            fontSize: 11,
          }}
        >
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> naviguer
          </span>
          <span>
            <kbd>↵</kbd> ouvrir
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}
