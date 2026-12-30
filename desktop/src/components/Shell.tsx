import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  BadgeCheck,
  CalendarClock,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Gauge,
  KeyRound,
  ListTree,
  LogOut,
  PlayCircle,
  Plug,
  Settings,
  Sparkles,
  Users,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { approvalsApi, authApi } from "../lib/api";
import { fetchMetrics, heartbeatAge } from "../lib/metrics";
import { isDesktop, notify } from "../lib/notify";
import { clearSession, getUser } from "../lib/session";
import { CommandPalette } from "./CommandPalette";
import { NoticeWatcher } from "./NoticeWatcher";
import { TitleBar } from "./TitleBar";

const SECTIONS: {
  label: string;
  items: { to: string; label: string; icon: typeof Gauge; end?: boolean }[];
}[] = [
  {
    label: "Moteur",
    items: [
      { to: "/", label: "Cockpit", icon: Gauge, end: true },
      { to: "/workflows", label: "Workflows", icon: WorkflowIcon },
      { to: "/runs", label: "Exécutions", icon: PlayCircle },
      { to: "/approvals", label: "Approbations", icon: BadgeCheck },
      { to: "/assistant", label: "Assistant", icon: Sparkles },
    ],
  },
  {
    label: "Exploitation",
    items: [
      { to: "/schedules", label: "Schedules", icon: CalendarClock },
      { to: "/queue", label: "Queue", icon: ListTree },
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Réglages",
    items: [
      { to: "/integrations", label: "Intégrations", icon: Plug },
      { to: "/keys", label: "Clés API", icon: KeyRound },
      { to: "/team", label: "Équipe", icon: Users },
      { to: "/settings", label: "Instance", icon: Settings },
    ],
  },
];

function initials(name: string | undefined, email: string | undefined): string {
  const source = (name ?? "").trim() || (email ?? "").trim();
  if (!source) return "?";
  const parts = source.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "");
  return letters.join("") || source[0].toUpperCase();
}

const COLLAPSED_W = 56;

export function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = getUser();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // Badge de la sidebar : combien de demandes attendent une réponse.
  const pending = useQuery({
    queryKey: ["approvals", "pending"],
    queryFn: () => approvalsApi.pending(),
    refetchInterval: 30_000,
  });
  const pendingCount = pending.data?.data?.length ?? 0;

  // Le battement du scheduler, en bas de la sidebar.
  const metrics = useQuery({
    queryKey: ["metrics"],
    queryFn: fetchMetrics,
    refetchInterval: 30_000,
    retry: false,
  });
  const hbAge = heartbeatAge(metrics.data);
  const daemonOk = hbAge !== null && hbAge < 90;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    const onPalette = () => setPaletteOpen((open) => !open);
    window.addEventListener("keydown", onKey);
    window.addEventListener("workless:palette", onPalette);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("workless:palette", onPalette);
    };
  }, []);

  // Une fois par session : la dernière release GitHub est-elle plus récente ?
  // Même boucle que l'app desktop Hermes : vérifier, prévenir, l'utilisateur décide.
  useEffect(() => {
    if (!isDesktop() || sessionStorage.getItem("workless.update-checked")) return;
    sessionStorage.setItem("workless.update-checked", "1");
    void (async () => {
      try {
        const { check } = await import("@tauri-apps/plugin-updater");
        const u = await check();
        if (u) {
          void notify("Workless", `Mise à jour ${u.version} disponible — Réglages pour l'installer.`);
        }
      } catch {
        // hors ligne, pas de manifeste : silencieux
      }
    })();
  }, []);

  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      // the token may already be dead — the local session goes anyway
    }
    clearSession();
    navigate("/login");
  };

  const wsName = user?.workspace?.name ?? "Workspace";
  const width = collapsed ? COLLAPSED_W : "var(--sidebar-w)";

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--ground)" }}>
      <TitleBar />

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <aside
          style={{
            width,
            minWidth: width,
            borderRight: "1px solid var(--rule-strong)",
            background: "var(--ground)",
            display: "flex",
            flexDirection: "column",
            transition: "width var(--med) var(--ease), min-width var(--med) var(--ease)",
          }}
        >
          {/* Workspace */}
          <div style={{ padding: collapsed ? "10px 8px 4px" : "10px 10px 4px" }}>
            <button
              onClick={() => navigate("/settings")}
              title={wsName}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                width: "100%",
                padding: collapsed ? "4px 0" : "5px 6px",
                justifyContent: collapsed ? "center" : "flex-start",
                background: "transparent",
                border: 0,
                borderRadius: "var(--r-sm)",
                cursor: "pointer",
                color: "var(--paper)",
              }}
            >
              <span
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  background: "var(--raised)",
                  border: "1px solid var(--rule-strong)",
                  display: "grid",
                  placeItems: "center",
                  fontFamily: "var(--mono)",
                  fontSize: 10,
                  color: "var(--muted)",
                  flexShrink: 0,
                }}
              >
                {initials(wsName, undefined).slice(0, 2)}
              </span>
              {!collapsed && (
                <>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      flex: 1,
                      textAlign: "left",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {wsName}
                  </span>
                  <ChevronDown size={13} color="var(--faint)" aria-hidden="true" />
                </>
              )}
            </button>
          </div>

          <nav style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: collapsed ? "2px 8px 8px" : "8px 10px 8px" }}>
            {SECTIONS.map((section) => (
              <div key={section.label} style={{ marginBottom: 10 }}>
                {!collapsed && (
                  <div className="eyebrow" style={{ padding: "8px 10px 5px" }}>
                    {section.label}
                  </div>
                )}
                {collapsed && <div style={{ height: 8 }} />}
                {section.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={collapsed ? item.label : undefined}
                    style={({ isActive }) => ({
                      position: "relative",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: collapsed ? "center" : "flex-start",
                      gap: 9,
                      padding: collapsed ? "8px 0" : "7px 10px",
                      marginBottom: 1,
                      borderRadius: "var(--r-sm)",
                      fontSize: 13,
                      textDecoration: "none",
                      color: isActive ? "var(--paper)" : "var(--muted)",
                      background: isActive ? "var(--zinc-900)" : "transparent",
                      fontWeight: isActive ? 500 : 450,
                      transition: "background var(--fast) var(--ease), color var(--fast) var(--ease)",
                    })}
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            style={{
                              position: "absolute",
                              left: -1,
                              top: 7,
                              bottom: 7,
                              width: 1,
                              background: "var(--paper)",
                            }}
                          />
                        )}
                        <item.icon size={16} strokeWidth={1.5} />
                        {!collapsed && <span style={{ flex: 1 }}>{item.label}</span>}
                        {item.to === "/approvals" && pendingCount > 0 && (
                          <span
                            style={{
                              minWidth: 18,
                              height: 18,
                              padding: collapsed ? 0 : "0 5px",
                              borderRadius: 999,
                              background: "var(--ochre)",
                              color: "var(--ground)",
                              fontFamily: "var(--mono)",
                              fontSize: 10,
                              lineHeight: "18px",
                              textAlign: "center",
                            }}
                          >
                            {pendingCount}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          {/* Daemon */}
          <div
            style={{
              borderTop: "1px solid var(--rule)",
              padding: collapsed ? "8px 0 4px" : "9px 14px 3px",
              display: "flex",
              alignItems: "center",
              justifyContent: collapsed ? "center" : "flex-start",
              gap: 7,
            }}
            title={daemonOk ? "Scheduler en vie" : "Pas de battement récent"}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 999,
                background: daemonOk ? "var(--ok)" : "var(--idle)",
                flexShrink: 0,
              }}
            />
            {!collapsed && (
              <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)" }}>
                {daemonOk ? `daemon · ${hbAge}s` : hbAge === null ? "daemon · —" : `daemon · ${hbAge}s`}
              </span>
            )}
          </div>

          {/* Utilisateur + repli */}
          <div
            style={{
              padding: collapsed ? "4px 0 8px" : "4px 10px 10px",
              display: "flex",
              alignItems: "center",
              justifyContent: collapsed ? "center" : "flex-start",
              gap: 8,
            }}
          >
            {collapsed ? (
              <button className="btn ghost sm" onClick={() => setCollapsed(false)} title="Déplier la sidebar" aria-label="Déplier la sidebar">
                <ChevronsRight size={15} strokeWidth={1.5} />
              </button>
            ) : (
              <>
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: "50%",
                    background: "var(--paper)",
                    color: "var(--signal-ink)",
                    display: "grid",
                    placeItems: "center",
                    fontFamily: "var(--mono)",
                    fontSize: 10,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {initials(user?.name, user?.email)}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {user?.name ?? "—"}
                  </div>
                  <div
                    className="eyebrow"
                    style={{ letterSpacing: 0, textTransform: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {user?.email ?? ""}
                  </div>
                </div>
                <button className="btn ghost sm" onClick={logout} title="Se déconnecter" aria-label="Se déconnecter">
                  <LogOut size={14} strokeWidth={1.5} />
                </button>
                <button className="btn ghost sm" onClick={() => setCollapsed(true)} title="Replier la sidebar" aria-label="Replier la sidebar">
                  <ChevronsLeft size={15} strokeWidth={1.5} />
                </button>
              </>
            )}
          </div>
        </aside>

        <main
          style={{
            flex: 1,
            minWidth: 0,
            overflowY: "auto",
            background: "var(--canvas)",
            padding: "24px 32px 48px",
          }}
        >
          <div key={location.pathname} className="anim-in">
            <Outlet />
          </div>
        </main>
      </div>

      <AnimatePresence>
        {paletteOpen && <CommandPalette key="palette" onClose={() => setPaletteOpen(false)} />}
      </AnimatePresence>
      <NoticeWatcher />
    </div>
  );
}
