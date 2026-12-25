"use client";

// Scroll Progress from Blank by Craftwork
// Copyright (c) 2026 Craftwork. Craftwork License, use in your projects, no resale: https://craftwork.design/license#components
// Source: https://github.com/craftwork-design/blank-new (f6d6614), via craftwork.design
//
// Adapted from Magic UI (MIT, © Magic UI) — https://magicui.design/docs/components/scroll-progress
//
// Adapté pour Workless : la barre est un cheveu blanc (--color-signal) d'1px
// au-dessus de l'en-tête collant — elle ne bouge que quand le lecteur défile,
// donc pas de variante « reduced motion ». Posée par la landing seulement.

import * as React from "react";
import { motion, useScroll } from "motion/react";

import { cn } from "@/lib/utils";

function ScrollProgress({ className }: { className?: string }) {
  const { scrollYProgress } = useScroll();

  return (
    <motion.div
      data-slot="scroll-progress"
      aria-hidden="true"
      className={cn("fixed inset-x-0 top-0 z-50 h-px origin-left bg-signal/70", className)}
      style={{ scaleX: scrollYProgress }}
    />
  );
}

export { ScrollProgress };
