import { getServerUrl } from "./session";

/** Le format Prometheus texte de /api/metrics → un dictionnaire plat. */
export async function fetchMetrics(): Promise<Record<string, number>> {
  const res = await fetch(`${getServerUrl()}/api/metrics`);
  if (!res.ok) throw new Error(`metrics ${res.status}`);
  const text = await res.text();
  const out: Record<string, number> = {};
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*(?:\{[^}]*\})?)\s+([-+0-9.eE]+)$/);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

/** L'âge en secondes du dernier battement du scheduler (null si absent). */
export function heartbeatAge(metrics: Record<string, number> | undefined): number | null {
  const ts = metrics?.workless_heartbeat_timestamp;
  if (typeof ts !== "number") return null;
  return Math.max(0, Math.floor(Date.now() / 1000) - ts);
}
