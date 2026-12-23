/** Le triangle Workless — le favicon du web, décliné pour la fenêtre. */
export function Mark({ size = 12, color = "var(--signal)" }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path d="M50 8 L92 88 H8 Z" fill={color} />
    </svg>
  );
}
