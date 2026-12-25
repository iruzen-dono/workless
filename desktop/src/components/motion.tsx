import * as React from "react";
import { motion, useReducedMotion } from "motion/react";

/**
 * Le vocabulaire du web, côté desktop : même courbe, même respect de
 * « réduire les animations ». Le desktop n'a que trois primitives — Reveal
 * (une section qui monte en fondu) et le reste vient de `motion/react` au
 * cas par cas (panneau, palette, pastille).
 */
export const EASE_OUT = [0.2, 0.7, 0.2, 1] as const;

/** Une section qui arrive : 12 px de bas en haut + fondu, 500 ms. */
export function Reveal({
  children,
  delay = 0,
  y = 12,
  style,
  className,
}: {
  children?: React.ReactNode;
  delay?: number;
  y?: number;
  style?: React.CSSProperties;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      style={style}
      initial={reduce ? false : { opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE_OUT, delay }}
    >
      {children}
    </motion.div>
  );
}
