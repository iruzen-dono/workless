/**
 * Pretty-prints a JSON payload in a scrollable block.
 *
 * `null` and `undefined` render as `{}` instead of `null` — the execution detail
 * page used to print them raw through `JSON.stringify(value ?? {})` inline and
 * two copies of that drifted apart. Every input/output panel goes through here.
 */
export function JsonBlock({ value, muted = false }: { value: unknown; muted?: boolean }) {
  return (
    <pre
      data-testid="json-block"
      className={`max-h-64 overflow-auto rounded bg-zinc-950 p-2 text-[11px] ${
        muted ? "text-zinc-500" : "text-zinc-400"
      }`}
    >
      {JSON.stringify(value ?? {}, null, 2)}
    </pre>
  );
}
