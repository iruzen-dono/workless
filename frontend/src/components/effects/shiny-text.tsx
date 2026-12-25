"use client";

/*
   Shiny Text — from Blank by Craftwork (Craftwork License, use in your projects, no resale)
   https://craftwork.design/components/blank/shiny-text — adapted from Magic UI (MIT)
   Adapted to the Workless tokens (--color-paper highlight on --color-muted base), Tailwind 4.
   A highlight sweeps across muted text — the highlight is clipped to the glyphs, so it follows the theme.
*/

import * as React from "react";
import { motion, useInView, useReducedMotion, type HTMLMotionProps } from "motion/react";

import { cn } from "@/lib/utils";

interface ShinyTextProps extends Omit<HTMLMotionProps<"span">, "children"> {
  children?: React.ReactNode;
  /** Seconds for one sweep. */
  duration?: number;
  /** Seconds between sweeps. */
  repeatDelay?: number;
  /** Half-width of the highlight, in px per character of text. */
  spread?: number;
}

function ShinyText({ duration = 2.5, repeatDelay = 1, spread = 2, className, style, children, ...props }: ShinyTextProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref);
  const reduceMotion = useReducedMotion();
  const animate = inView && !reduceMotion;
  const length = typeof children === "string" ? children.length : 12;
  const highlight = `${Math.min(length * spread, 240)}px`;

  return (
    <motion.span
      ref={ref}
      className={cn("inline-block bg-clip-text bg-no-repeat text-transparent", className)}
      style={
        {
          "--shiny-spread": highlight,
          backgroundImage:
            "linear-gradient(90deg, transparent calc(50% - var(--shiny-spread)), var(--color-paper) calc(50% - var(--shiny-spread)), var(--color-paper) calc(50% + var(--shiny-spread)), transparent calc(50% + var(--shiny-spread))), linear-gradient(var(--color-muted), var(--color-muted))",
          backgroundSize: "250% 100%, auto",
          ...style,
        } as React.CSSProperties
      }
      initial={{ backgroundPosition: "100% center" }}
      animate={{ backgroundPosition: animate ? "0% center" : "100% center" }}
      transition={animate ? { duration, repeat: Infinity, repeatDelay, ease: "linear" } : { duration: 0 }}
      {...props}
    >
      {children}
    </motion.span>
  );
}

export { ShinyText };
