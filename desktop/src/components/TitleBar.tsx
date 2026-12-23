import { useEffect, useState } from "react";
import { getServerUrl } from "../lib/session";
import { Mark } from "./Mark";
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  startWindowResize,
  toggleMaximizeWindow,
  type ResizeEdge,
} from "../lib/window";

function Glyph({ d }: { d: string }) {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const EDGES: { dir: ResizeEdge; style: React.CSSProperties }[] = [
  { dir: "North", style: { top: 0, left: 6, right: 6, height: 4, cursor: "ns-resize" } },
  { dir: "South", style: { bottom: 0, left: 6, right: 6, height: 4, cursor: "ns-resize" } },
  { dir: "West", style: { left: 0, top: 6, bottom: 6, width: 4, cursor: "ew-resize" } },
  { dir: "East", style: { right: 0, top: 6, bottom: 6, width: 4, cursor: "ew-resize" } },
  { dir: "NorthWest", style: { top: 0, left: 0, width: 10, height: 10, cursor: "nwse-resize" } },
  { dir: "NorthEast", style: { top: 0, right: 0, width: 10, height: 10, cursor: "nesw-resize" } },
  { dir: "SouthWest", style: { bottom: 0, left: 0, width: 10, height: 10, cursor: "nesw-resize" } },
  { dir: "SouthEast", style: { bottom: 0, right: 0, width: 10, height: 10, cursor: "nwse-resize" } },
];

/**
 * La barre de titre de l'app — la fenêtre est dessinée sans cadre natif
 * (`decorations: false`), donc c'est ici que se font le glissement, les huit
 * bords de redimensionnement et les trois boutons.
 */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = () => {
      void isWindowMaximized().then((v) => {
        if (alive) setMaximized(v);
      });
    };
    check();
    const t = window.setInterval(check, 1200);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  let host = getServerUrl();
  try {
    host = new URL(getServerUrl()).host;
  } catch {
    // keep the raw value
  }

  return (
    <>
      <header
        data-tauri-drag-region=""
        style={{
          height: "var(--titlebar-h)",
          minHeight: "var(--titlebar-h)",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 4px 0 14px",
          background: "var(--ground)",
          borderBottom: "1px solid var(--rule)",
          userSelect: "none",
          position: "relative",
          zIndex: 40,
        }}
      >
        <span
          data-tauri-drag-region=""
          style={{ display: "inline-flex", alignItems: "center", gap: 7, pointerEvents: "none" }}
        >
          <Mark />
          <span
            style={{
              fontFamily: "var(--serif)",
              fontSize: 16.5,
              fontWeight: 500,
              letterSpacing: "-0.01em",
              color: "var(--paper)",
            }}
          >
            Workless
          </span>
        </span>
        <span style={{ color: "var(--rule-strong)" }}>·</span>
        <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--faint)" }}>{host}</span>

        <div style={{ flex: 1 }} data-tauri-drag-region="" />

        <button className="winbtn" onClick={() => void minimizeWindow()} aria-label="Réduire" title="Réduire">
          <Glyph d="M2.5 6h7" />
        </button>
        <button
          className="winbtn"
          onClick={() => void toggleMaximizeWindow()}
          aria-label={maximized ? "Restaurer" : "Agrandir"}
          title={maximized ? "Restaurer" : "Agrandir"}
        >
          {maximized ? (
            <Glyph d="M3.5 4.5h4v4h-4z M2.5 3.5h4v1" />
          ) : (
            <Glyph d="M2.5 2.5h7v7h-7z" />
          )}
        </button>
        <button className="winbtn close" onClick={() => void closeWindow()} aria-label="Fermer" title="Fermer">
          <Glyph d="M3 3l6 6 M9 3l-6 6" />
        </button>
      </header>

      {/* Les 8 bords : sans cadre natif, c'est ici que le redimensionnement se prend. */}
      {EDGES.map((e) => (
        <div
          key={e.dir}
          onMouseDown={(ev) => {
            ev.preventDefault();
            void startWindowResize(e.dir);
          }}
          style={{ position: "fixed", zIndex: 60, ...e.style }}
        />
      ))}
    </>
  );
}
