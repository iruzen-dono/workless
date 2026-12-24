"use client";

import * as React from "react";
import {
  MotionConfig,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type Variants,
} from "motion/react";
import { cn } from "@/lib/utils";

/**
 * The Noir motion vocabulary (docs/design.md, "Motion").
 *
 * Calm on purpose: entrances move 6px and fade, overlays take 150 ms, a list
 * staggered 45 ms an item, and nothing loops except the running dot. Only
 * opacity and transform are animated. `MotionProvider` sets
 * `reducedMotion="user"`, so a reader whose OS asks for less motion gets the
 * final frame — every primitive below inherits it.
 */

export const EASE_OUT = [0.2, 0.7, 0.2, 1] as const;

/** Wraps the app (providers.tsx): honours the OS "reduce motion" preference. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** One block arriving: 6px up, fade, 420 ms. `delay` in seconds. */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, ease: EASE_OUT, delay }}
    >
      {children}
    </motion.div>
  );
}

const STAGGER: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.045 } },
};

const STAGGER_ITEM: Variants = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE_OUT } },
};

/** A list that arrives one item at a time (45 ms apart). */
export function Stagger({
  children,
  className,
  style,
  "aria-hidden": ariaHidden,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  "aria-hidden"?: boolean;
}) {
  return (
    <motion.div
      className={className}
      style={style}
      aria-hidden={ariaHidden}
      variants={STAGGER}
      initial="hidden"
      animate="shown"
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
  style,
}: {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <motion.span className={className} style={style} variants={STAGGER_ITEM}>
      {children}
    </motion.span>
  );
}

/** Rounds and formats like the rest of the client: fr-FR, tabular figures. */
export function formatCount(value: number, decimalPlaces = 0, locale = "fr-FR"): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(Number(value.toFixed(decimalPlaces)));
}

/**
 * Number Ticker from Blank by Craftwork
 * Copyright (c) 2026 Craftwork. Craftwork License, use in your projects, no resale: https://craftwork.design/license#components
 * Source: https://github.com/craftwork-design/blank-new (f6d6614), via craftwork.design
 *
 * Adapted from Magic UI (MIT, © Magic UI) — https://magicui.design/docs/components/number-ticker
 *
 * Adapted for Workless: the licence header stays, the colours are the Noir
 * tokens (none needed — the figure inherits `numeral`/tabular), the locale is
 * fr-FR, and reduced motion lands on the final value at once.
 *
 * Counts from `startValue` to `value` on a spring when it scrolls into view,
 * and springs again whenever `value` changes. Digits are tabular, so the
 * width holds while it counts. With reduced motion it shows `value` at once.
 */
export function CountUp({
  value,
  startValue = 0,
  direction = "up",
  delay = 0,
  decimalPlaces = 0,
  locale = "fr-FR",
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  /** The number to land on. */
  value: number;
  /** The number to start from. */
  startValue?: number;
  /** `down` counts from `value` to `startValue` instead. */
  direction?: "up" | "down";
  /** Seconds to wait after coming into view. */
  delay?: number;
  decimalPlaces?: number;
  /** Locale for digit grouping and the decimal mark. */
  locale?: string;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const reduceMotion = useReducedMotion();
  const from = direction === "down" ? value : startValue;
  const to = direction === "down" ? startValue : value;
  const motionValue = useMotionValue(from);
  const spring = useSpring(motionValue, { damping: 60, stiffness: 100 });
  const inView = useInView(ref, { once: true, margin: "0px" });

  const format = React.useCallback(
    (n: number) => formatCount(n, decimalPlaces, locale),
    [locale, decimalPlaces]
  );

  React.useEffect(() => {
    if (reduceMotion) {
      motionValue.jump(to);
      spring.jump(to);
      if (ref.current) ref.current.textContent = format(to);
      return;
    }
    if (!inView) return;
    const timer = setTimeout(() => motionValue.set(to), delay * 1000);
    return () => clearTimeout(timer);
  }, [reduceMotion, inView, delay, to, motionValue, spring, format]);

  // Writes straight to the DOM: a re-render per spring frame is wasted work.
  React.useEffect(
    () =>
      spring.on("change", (latest) => {
        if (ref.current) ref.current.textContent = format(latest);
      }),
    [spring, format]
  );

  return (
    <span
      ref={ref}
      data-slot="count-up"
      className={cn("inline-block tabular-nums", className)}
      {...props}
    >
      {format(from)}
    </span>
  );
}
