"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";

import { EASE_OUT } from "@/components/motion/motion";

/**
 * Les deux gestes du moteur, côte à côte : reprendre à l'étape qui a échoué,
 * ou rejouer la définition épinglée. Deux onglets plutôt que deux blocs empilés
 * — le lecteur choisit celui qui l'intéresse et la barre blanche glisse de
 * l'un à l'autre (layoutId), le log échangé arrive en 6 px.
 */

type Line = [string, string];
type TabId = "reprendre" | "rejouer";

const RETRY_LOG: Line[] = [
  ["# reprend à l'étape 06, avec la même entrée", "text-faint"],
  ["$ php artisan workless:run 1284 --wait", ""],
  ["  01–05  déjà terminées", "text-faint"],
  ["  06     envoi à la finance … 200", ""],
  ["  07–09  terminées", "text-faint"],
  ["", ""],
  ["  completed en 2 907 ms · exit 0", "text-ok"],
];

const REPLAY_LOG: Line[] = [
  ["# la définition telle quelle, plus tard", "text-faint"],
  ["$ php artisan workless:replay 1284", ""],
  ["  épinglée    v7 · 2026-11-28", ""],
  ["  run         nº 1391 démarré", ""],
  ["  identique   9 étapes, mêmes entrées", ""],
  ["", ""],
  ["  divergences : 0", "text-ok"],
];

const TABS: { id: TabId; label: string; lines: Line[] }[] = [
  { id: "reprendre", label: "Reprendre", lines: RETRY_LOG },
  { id: "rejouer", label: "Rejouer", lines: REPLAY_LOG },
];

export function LogTabs() {
  const [active, setActive] = React.useState<TabId>("reprendre");
  const tab = TABS.find((candidate) => candidate.id === active) ?? TABS[0];

  return (
    <div className="min-w-0">
      <div
        role="tablist"
        aria-label="Reprendre ou rejouer"
        className="flex items-center gap-6 border-b border-rule"
      >
        {TABS.map((candidate) => {
          const selected = candidate.id === active;
          return (
            <button
              key={candidate.id}
              id={`log-tab-${candidate.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(candidate.id)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                event.preventDefault();
                const next = TABS[(TABS.indexOf(candidate) + 1) % TABS.length];
                setActive(next.id);
                document.getElementById(`log-tab-${next.id}`)?.focus();
              }}
              className={
                "relative pb-2.5 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors " +
                (selected ? "text-paper" : "text-muted hover:text-paper")
              }
            >
              {candidate.label}
              {selected && (
                <motion.span
                  layoutId="log-tab-underline"
                  aria-hidden
                  className="absolute inset-x-0 -bottom-px h-px bg-signal"
                  transition={{ duration: 0.24, ease: EASE_OUT }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="relative mt-6">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab.id}
            role="tabpanel"
            aria-labelledby={`log-tab-${tab.id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
          >
            <pre className="overflow-x-auto border border-rule bg-surface p-4 font-mono text-[11.5px] leading-[1.7]">
              {tab.lines.map(([line, className], index) => (
                <div key={index} className={className || undefined}>
                  {line || "\u00A0"}
                </div>
              ))}
            </pre>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
