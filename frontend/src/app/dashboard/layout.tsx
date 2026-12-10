"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  Workflow,
  PlayCircle,
  Cable,
  BarChart3,
  Home,
  ChevronLeft,
  Clock,
  Activity,
  UserCheck,
  LogOut,
  Loader2,
  Bot,
  KeyRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { authApi } from "@/lib/api";
import { clearToken } from "@/lib/auth";
import { useCurrentUser } from "@/lib/use-current-user";

/**
 * The shell is an index, not a menu: numbered sections on a hairline rail, the
 * way a printed document lists its parts. No fills, no pills — the only colour
 * in the rail is the rust bar on the section you are reading.
 */
const navItems = [
  { href: "/dashboard", label: "Tableau", icon: Home, section: "sommaire" },
  { href: "/dashboard/assistant", label: "Assistant", icon: Bot, section: "sommaire" },
  { href: "/dashboard/workflows", label: "Workflows", icon: Workflow, section: "moteur" },
  { href: "/dashboard/executions", label: "Exécutions", icon: PlayCircle, section: "moteur" },
  { href: "/dashboard/approvals", label: "Approvals", icon: UserCheck, section: "moteur" },
  { href: "/dashboard/schedules", label: "Schedules", icon: Clock, section: "moteur" },
  { href: "/dashboard/integrations", label: "Intégrations", icon: Cable, section: "système" },
  { href: "/dashboard/keys", label: "Clés d'API", icon: KeyRound, section: "système" },
  { href: "/dashboard/queue", label: "Queue", icon: Activity, section: "système" },
  { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3, section: "système" },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  // No token means /auth/me answers 401: the API client clears it and redirects,
  // so this component only has to wait for a user before rendering the shell.
  const { data: me, isLoading, isError } = useCurrentUser();
  const user = me?.data;
  const ready = !isLoading && Boolean(user);

  useEffect(() => {
    if (isError) {
      clearToken();
      router.replace("/login");
    }
  }, [isError, router]);

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // The token may already be gone server-side; the local one goes anyway.
    } finally {
      clearToken();
      router.replace("/login");
    }
  };

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-ground text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-ground text-paper md:flex-row">
      {/* A sidebar on a desk, a scrollable index strip on a phone. */}
      <aside
        aria-label="Index des sections"
        className={cn(
          "flex shrink-0 overflow-x-auto border-b border-rule bg-surface transition-[width] duration-150 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-b-0 md:border-r",
          "w-full md:w-auto",
          collapsed ? "md:w-[68px]" : "md:w-[236px]"
        )}
      >
        {/* The one place the product says its name */}
        <div className="hidden shrink-0 border-rule px-5 py-5 md:block md:border-b">
          <Link href="/dashboard" className="block">
            <span className="font-display text-[22px] leading-none tracking-tight text-paper">
              Workless
            </span>
            {!collapsed && <span className="eyebrow mt-2 block">moteur de workflows</span>}
          </Link>
        </div>

        <nav className="flex flex-1 items-stretch md:block md:overflow-y-auto md:py-3">
          {navItems.map((item, index) => {
            const isActive =
              pathname === item.href || pathname.startsWith(item.href + "/");
            // The group title is printed once: on the first item of a new section.
            const startsSection = index === 0 || navItems[index - 1].section !== item.section;

            return (
              <div key={item.href}>
                {startsSection && !collapsed && (
                  <p className="eyebrow hidden px-5 pt-4 pb-2 md:block">{item.section}</p>
                )}
                {startsSection && collapsed && (
                  <div className="mx-4 my-2 hidden h-px bg-rule md:block" />
                )}
                <Link
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    "relative flex shrink-0 items-center gap-3 py-2 pr-4 text-sm transition-colors md:shrink",
                    collapsed ? "justify-center px-0" : "pl-4 md:pl-5",
                    isActive ? "text-paper" : "text-muted hover:text-paper"
                  )}
                >
                  {/* The only colour in the rail: a 2px rust bar on the current section */}
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-0 top-0 h-full w-[2px]",
                      isActive ? "bg-signal" : "bg-transparent"
                    )}
                  />
                  <span className="font-mono text-[10px] tabular-nums text-faint">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <item.icon className="h-[15px] w-[15px] shrink-0 opacity-70" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              </div>
            );
          })}
        </nav>

        {/* Account: initials in a square, the way a ledger signs a page */}
        <div className="hidden border-t border-rule px-4 py-3 md:block">
          <div className={cn("flex items-center gap-3", collapsed && "justify-center")}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center border border-rule-strong font-mono text-[11px] text-paper">
              {user?.name?.charAt(0)?.toUpperCase() ?? "?"}
            </span>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] leading-tight text-paper">
                  {user?.name ?? "Compte"}
                </p>
                <p className="truncate font-mono text-[10px] text-faint">
                  {user?.email ?? ""}
                </p>
              </div>
            )}
            {!collapsed && (
              <button
                onClick={handleLogout}
                title="Se déconnecter"
                aria-label="Se déconnecter"
                className="text-faint transition-colors hover:text-brick"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Déplier l'index" : "Replier l'index"}
          className="hidden items-center justify-center border-t border-rule py-2 text-faint hover:text-paper md:flex"
        >
          <ChevronLeft className={cn("h-4 w-4 transition-transform", collapsed && "rotate-180")} />
        </button>
      </aside>

      <main className="flex-1 overflow-auto bg-ground">{children}</main>
    </div>
  );
}
