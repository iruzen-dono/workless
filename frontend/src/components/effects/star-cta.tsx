"use client";

import Link from "next/link";

import StarBorder from "./star-border";

/**
 * Le CTA final : le lien Next passé à StarBorder côté client — `as={Link}` est
 * une fonction, donc intraçable depuis un Server Component (page.tsx).
 */
export function StarCta({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <StarBorder
      as={Link}
      href={href}
      radius={6}
      thickness={1}
      glow={0.45}
      duration={5}
      backgroundColor="#111113"
      textColor="#fafafa"
      className="text-[13px]"
    >
      {children}
    </StarBorder>
  );
}
