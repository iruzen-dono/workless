import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  BarChart3,
  BadgeCheck,
  CalendarClock,
  Gauge,
  KeyRound,
  ListTree,
  LogOut,
  PlayCircle,
  Plug,
  Search,
  Settings,
  Sparkles,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { clearSession, getServerUrl, getUser } from "../lib/session";
import { authApi } from "../lib/api";
import { CommandPalette } from "./CommandPalette";
import { NoticeWatcher } from "./NoticeWatcher";

const SECTIONS: { label: string; items: { to: string; label: string; icon: typeof Gauge; end?: boolean }[] }[] = [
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
      { to: "/settings", label: "Instance", icon: Settings },
    ],
  },
];

export function Shell() {
  const navigate = useNavigate();
  const user = getUser();
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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

  let host = getServerUrl();
  try {
    host = new URL(getServerUrl()).host;
  } catch {
    // keep the raw url
  }

  return (
    <div style={{ display: "flex", height: "100%" }}>
      <aside
        style={{
          width: "var(--sidebar-w)",
          minWidth: "var(--sidebar-w)",
          borderRight: "1px solid var(--rule)",
          background: "var(--surface)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ padding: "14px 14px 10px" }}>
          <div style={{ fontFamily: "var(--mono)", fontWeight: 700, letterSpacing: "0.06em" }}>WORKLESS</div>
          <div className="eyebrow" style={{ marginTop: 2 }}>
            desktop · {host}
          </div>
        </div>
        <hr className="hairline" />

        <nav style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
          {SECTIONS.map((section) => (
            <div key={section.label} style={{ marginBottom: 10 }}>
              <div className="eyebrow" style={{ padding: "6px 14px" }}>
                {section.label}
              </div>
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  style={({ isActive }) => ({
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 14px",
                    fontSize: 12,
                    textDecoration: "none",
                    color: isActive ? "var(--paper)" : "var(--muted)",
                    background: isActive ? "var(--signal-soft)" : "transparent",
                    borderLeft: isActive ? "2px solid var(--signal)" : "2px solid transparent",
                  })}
                >
                  <item.icon size={14} strokeWidth={1.8} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <hr className="hairline" />
        <div style={{ padding: "10px 14px", display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {user?.name ?? "—"}
            </div>
            <div className="eyebrow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {user?.email ?? ""}
            </div>
          </div>
          <button className="btn ghost sm" onClick={logout} title="Se déconnecter" aria-label="Se déconnecter">
            <LogOut size={13} />
          </button>
        </div>
      </aside>

      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <header
          style={{
            height: "var(--topbar-h)",
            minHeight: "var(--topbar-h)",
            borderBottom: "1px solid var(--rule)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 14px",
            background: "var(--surface)",
          }}
        >
          <button
            className="btn ghost sm"
            onClick={() => setPaletteOpen(true)}
            style={{ gap: 8, color: "var(--muted)" }}
            aria-label="Ouvrir la palette de commandes"
          >
            <Search size={13} />
            <span>Aller à…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="eyebrow">{host}</span>
        </header>

        <main style={{ flex: 1, overflowY: "auto", padding: "18px 22px 40px" }}>
          <Outlet />
        </main>
      </div>

      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
      <NoticeWatcher />
    </div>
  );
}
