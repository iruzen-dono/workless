"use client";

import * as React from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { motion } from "motion/react";

import { EASE_OUT } from "@/components/motion/motion";

const COMMANDS = [
  "git clone https://github.com/iruzen-dono/workless",
  "cd workless && docker compose up -d",
];

/**
 * Le bloc « installer » : les deux commandes, un bouton qui les copie toutes
 * les deux (une ligne chacune), et une coche qui prend la place de l'icône
 * pendant 1,6 s. Le bouton reste sobre — fantôme, hairline — la seule chose
 * qui bouge est l'icône.
 */
export function CopyInstall() {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  async function copy() {
    const text = COMMANDS.join("\n");
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Clipboard API refusée (permission, contexte non sécurisé) : repli
      // classique sur une zone de texte invisible. Si ça échoue aussi, le
      // bouton ne ment pas — il ne dit pas « Copié ».
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(area);
    }
    if (!ok) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="min-w-0 overflow-hidden border border-rule bg-surface p-4">
      <div className="flex items-center gap-2 border-b border-rule pb-3">
        <Terminal className="h-3.5 w-3.5 text-muted" aria-hidden />
        <p className="eyebrow">quatre minutes, depuis un clone</p>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Commandes copiées" : "Copier les commandes"}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-rule px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted transition-colors hover:border-rule-strong hover:text-paper"
        >
          <motion.span
            key={copied ? "check" : "copy"}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="inline-flex"
            aria-hidden
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </motion.span>
          {copied ? "Copié" : "Copier"}
        </button>
      </div>
      <pre tabIndex={0} className="mt-3 overflow-x-auto font-mono text-[11.5px] leading-[1.8]">
        {"$ " + COMMANDS[0] + "\n" + "$ " + COMMANDS[1] + "\n  → builder :3000 · api :8000 · queue et scheduler"}
      </pre>
    </div>
  );
}
