import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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
import { approvalsApi, authApi } from "../lib/api";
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

export function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = getUser();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Badge de la sidebar : combien de demandes attendent une réponse.
  const pending = useQuery({
    queryKey: ["approvals", "pending"],
    queryFn: () => approvalsApi.pending(),
    refetchInterval: 30_000,
  });
  const pendingCount = pending.data?.data?.length ?? 0;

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

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <TitleBar />

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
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
          <div style={{ padding: "12px 10px 6px" }}>
            <button
              onClick={() => setPaletteOpen(true)}
              aria-label="Ouvrir la palette de commandes"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                width: "100%",
                padding: "7px 10px",
                borderRadius: "var(--r-sm)",
                border: "1px solid var(--rule)",
                background: "var(--raised)",
                color: "var(--faint)",
                fontSize: 12.5,
                cursor: "pointer",
                boxShadow: "var(--shadow-1)",
                transition: "border-color var(--fast) var(--ease)",
              }}
            >
              <Search size={13} />
              <span>Aller à…</span>
              <span style={{ marginLeft: "auto" }}>
                <kbd>Ctrl K</kbd>
              </span>
            </button>
          </div>

          <nav style={{ flex: 1, overflowY: "auto", padding: "2px 10px 10px" }}>
            {SECTIONS.map((section) => (
              <div key={section.label} style={{ marginBottom: 12 }}>
                <div className="eyebrow" style={{ padding: "8px 10px 5px" }}>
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
                      gap: 9,
                      padding: "7px 10px",
                      marginBottom: 1,
                      borderRadius: "var(--r-sm)",
                      fontSize: 13,
                      textDecoration: "none",
                      color: isActive ? "var(--signal)" : "var(--muted)",
                      background: isActive ? "var(--signal-soft)" : "transparent",
                      fontWeight: isActive ? 600 : 450,
                      transition: "background var(--fast) var(--ease), color var(--fast) var(--ease)",
                    })}
                  >
                    <item.icon size={15} strokeWidth={1.8} />
                    <span style={{ flex: 1 }}>{item.label}</span>
                    {item.to === "/approvals" && pendingCount > 0 && (
                      <span
                        style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 999,
                          background: "var(--ochre)",
                          color: "var(--raised)",
                          fontFamily: "var(--mono)",
                          fontSize: 10,
                          lineHeight: "18px",
                          textAlign: "center",
                        }}
                      >
                        {pendingCount}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          <div
            style={{
              borderTop: "1px solid var(--rule)",
              padding: "10px 12px",
              display: "flex",
              alignItems: "center",
              gap: 9,
            }}
          >
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: "50%",
                background: "var(--signal)",
                color: "var(--signal-ink)",
                display: "grid",
                placeItems: "center",
                fontFamily: "var(--mono)",
                fontSize: 10.5,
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
              <LogOut size={13} />
            </button>
          </div>
        </aside>

        <main style={{ flex: 1, minWidth: 0, overflowY: "auto", padding: "24px 32px 48px" }}>
          <div key={location.pathname} className="anim-in">
            <Outlet />
          </div>
        </main>
      </div>

      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
      <NoticeWatcher />
    </div>
  );
}
