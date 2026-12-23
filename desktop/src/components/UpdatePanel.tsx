import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { ArrowUpCircle, CheckCircle2, RefreshCw, RotateCw } from "lucide-react";
import { isDesktop } from "../lib/notify";

type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "current" }
  | { phase: "available"; version: string; notes: string }
  | { phase: "downloading" }
  | { phase: "ready"; version: string }
  | { phase: "error"; message: string };

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Le bloc « Mises à jour » de la page Instance : même boucle que l'app desktop
 * Hermes (vérifier → télécharger → redémarrer) mais avec tauri-plugin-updater :
 * le manifeste latest.json est dans la dernière release GitHub.
 */
export function UpdatePanel() {
  const [version, setVersion] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState>({ phase: "idle" });
  const [pending, setPending] = useState<Update | null>(null);
  const [progress, setProgress] = useState<{ got: number; total: number }>({ got: 0, total: 0 });

  useEffect(() => {
    if (!isDesktop()) return;
    void getVersion()
      .then(setVersion)
      .catch(() => {});
  }, []);

  const doCheck = async () => {
    setState({ phase: "checking" });
    try {
      const found = await check();
      if (!found) {
        setPending(null);
        setState({ phase: "current" });
        return;
      }
      setPending(found);
      setState({ phase: "available", version: found.version, notes: found.body ?? "" });
    } catch (err) {
      setState({ phase: "error", message: errorText(err) });
    }
  };

  const doInstall = async () => {
    if (!pending) return;
    setState({ phase: "downloading" });
    setProgress({ got: 0, total: 0 });
    try {
      await pending.downloadAndInstall((event) => {
        if (event.event === "Started") {
          setProgress({ got: 0, total: event.data.contentLength ?? 0 });
        } else if (event.event === "Progress") {
          setProgress((p) => ({ ...p, got: p.got + event.data.chunkLength }));
        }
      });
      setState({ phase: "ready", version: pending.version });
    } catch (err) {
      setState({ phase: "error", message: errorText(err) });
    }
  };

  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.got / progress.total) * 100)) : null;

  if (!isDesktop()) {
    return (
      <div className="card" style={{ padding: "14px 16px", marginBottom: 24 }}>
        <p style={{ color: "var(--faint)", fontSize: 12, lineHeight: 1.5 }}>
          Les mises à jour automatiques ne sont actives que dans l&apos;application installée (pas dans
          le navigateur de dev).
        </p>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: "14px 16px", marginBottom: 24 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
          version {version ?? "…"}
        </span>

        {state.phase === "idle" && (
          <button className="btn sm" onClick={() => void doCheck()}>
            <RefreshCw size={12} /> Vérifier les mises à jour
          </button>
        )}

        {state.phase === "checking" && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--faint)", fontSize: 12 }}>
            <span className="spinner" style={{ width: 12, height: 12 }} /> Vérification…
          </span>
        )}

        {state.phase === "current" && (
          <>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--ok)", fontSize: 12.5 }}>
              <CheckCircle2 size={14} /> À jour.
            </span>
            <button className="btn sm ghost" onClick={() => void doCheck()}>
              Re-vérifier
            </button>
          </>
        )}

        {state.phase === "available" && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--paper)", fontSize: 12.5 }}>
            <ArrowUpCircle size={14} style={{ color: "var(--ochre)" }} /> Workless {state.version} est disponible
          </span>
        )}

        {state.phase === "downloading" && (
          <span style={{ color: "var(--faint)", fontSize: 12 }}>
            Téléchargement… {pct !== null ? `${pct} %` : ""}
          </span>
        )}

        {state.phase === "ready" && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--ok)", fontSize: 12.5 }}>
            <CheckCircle2 size={14} /> Installée — redémarre pour passer en {state.version}.
          </span>
        )}
      </div>

      {state.phase === "available" && (
        <>
          {state.notes && (
            <pre
              style={{
                marginTop: 10,
                padding: "10px 12px",
                background: "var(--raised)",
                border: "1px solid var(--rule)",
                borderRadius: "var(--r-sm)",
                fontFamily: "var(--mono)",
                fontSize: 11,
                lineHeight: 1.55,
                color: "var(--muted)",
                whiteSpace: "pre-wrap",
                maxHeight: 180,
                overflow: "auto",
              }}
            >
              {state.notes}
            </pre>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button className="btn sm primary" onClick={() => void doInstall()}>
              Installer {state.version}
            </button>
            <button className="btn sm ghost" onClick={() => void doCheck()}>
              Re-vérifier
            </button>
          </div>
        </>
      )}

      {state.phase === "downloading" && (
        <div
          style={{
            marginTop: 10,
            height: 4,
            borderRadius: 999,
            background: "var(--raised)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: pct !== null ? `${pct}%` : "30%",
              background: "var(--paper)",
              transition: "width var(--med) var(--ease)",
            }}
          />
        </div>
      )}

      {state.phase === "ready" && (
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button className="btn sm primary" onClick={() => void relaunch()}>
            <RotateCw size={12} /> Redémarrer maintenant
          </button>
        </div>
      )}

      {state.phase === "error" && (
        <p style={{ marginTop: 10, color: "var(--brick)", fontSize: 12 }} role="alert">
          {state.message}
        </p>
      )}

      <p style={{ color: "var(--faint)", fontSize: 11, marginTop: 10, lineHeight: 1.5 }}>
        Workless vérifie la dernière release GitHub au lancement et te prévient. Une mise à jour
        s&apos;installe par-dessus la version courante, sans la désinstaller.
      </p>
    </div>
  );
}
