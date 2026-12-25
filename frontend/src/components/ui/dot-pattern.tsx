// Dot Pattern from Blank by Craftwork
// Copyright (c) 2026 Craftwork. Craftwork License, use in your projects, no resale: https://craftwork.design/license#components
// Source: https://github.com/craftwork-design/blank-new (f6d6614), via craftwork.design
//
// Adapted from Magic UI (MIT, © Magic UI) — https://magicui.design/docs/components/dot-pattern
//
// Adapté pour Workless : motif statique seulement — le `glow` de Blank fait
// pulser des points en boucle, et Noir n'a qu'une seule boucle (le point du
// statut `running`). La couleur vient de `currentColor` : l'appelant choisit
// (`text-rule` par défaut, `text-rule-strong` pour appuyer).

import * as React from "react";

import { cn } from "@/lib/utils";

function DotPattern({
  width = 18,
  height = 18,
  cx = 1,
  cy = 1,
  cr = 1,
  className,
  ...props
}: Omit<React.ComponentProps<"svg">, "width" | "height" | "x" | "y" | "cx" | "cy"> & {
  /** Espacement horizontal entre les points, en px. */
  width?: number;
  /** Espacement vertical entre les points, en px. */
  height?: number;
  /** Décalage horizontal du point dans sa cellule, en px. */
  cx?: number;
  /** Décalage vertical du point dans sa cellule, en px. */
  cy?: number;
  /** Rayon du point, en px. */
  cr?: number;
}) {
  const id = React.useId();

  return (
    <svg
      data-slot="dot-pattern"
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 size-full text-rule", className)}
      {...props}
    >
      <defs>
        <pattern
          id={`${id}-dots`}
          width={width}
          height={height}
          x={0}
          y={0}
          patternUnits="userSpaceOnUse"
        >
          <circle cx={cx} cy={cy} r={cr} fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id}-dots)`} />
    </svg>
  );
}

export { DotPattern };
