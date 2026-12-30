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
  Users,
} from "lucide-react";
import { useState, ViewTransition } from "react";
import { useRouter } from "next/navigation";
import { authApi } from "@/lib/api";
import { clearToken } from "@/lib/auth";
import { useCurrentUser } from "@/lib/use-current-user";
import { WorkspaceSwitcher } from "@/components/shell/workspace-switcher";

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
  { href: "/dashboard/members", label: "Équipe", icon: Users, section: "système" },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  // A 401 is already handled by the API client itself (clearToken + full
  // reload to /login, lib/api.ts). Any other failure — 500, 429, offline —
  // must NOT sign the user out: this used to clear the token on `isError`, so
  // one flaky /auth/me logged the user out mid-work. Say so, offer a retry.
  const { data: me, isLoading, isError, refetch } = useCurrentUser();
  const user = me?.data;
  const ready = !isLoading && Boolean(user);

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

  if (isError && !user) {
    return (
      <div className="flex h-screen items-center justify-center bg-ground px-6">
        <div className="w-full max-w-sm border-t border-rule pt-5">
          <p className="eyebrow">session</p>
          <h1 className="mt-3 font-display text-[24px] leading-tight">
            L&apos;API n&apos;a pas répondu.
          </h1>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Votre session n&apos;est pas fermée : le serveur n&apos;a pas répondu (réseau, 500,
            trop de requêtes). Vérifiez l&apos;instance, puis réessayez.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-5 rounded-md border border-rule-strong px-3 py-1.5 text-[13px] text-paper transition-colors hover:bg-raised"
          >
            Réessayer
          </button>
        </div>
      </div>
    );
  }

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
                    "relative mx-2 flex shrink-0 items-center gap-3 rounded-md py-2 pr-3 text-sm transition-colors md:shrink",
                    collapsed ? "justify-center px-0" : "pl-3",
                    isActive ? "bg-raised text-paper" : "text-muted hover:bg-raised/60 hover:text-paper"
                  )}
                >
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

        <WorkspaceSwitcher collapsed={collapsed} />

        {/* Account: initials in a square, the way a ledger signs a page */}
        <div className="hidden border-t border-rule px-4 py-3 md:block">
          <div className={cn("flex items-center gap-3", collapsed && "justify-center")}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rule-strong bg-raised font-mono text-[11px] text-paper">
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

      <main className="flex-1 overflow-auto bg-ground">
        {/* View transition : le contenu se repose d'une page à l'autre (crossfade
            React 19.3), le rail et la barre restent en place — le document
            tourne sa page, l'index ne bouge pas. */}
        <ViewTransition key={pathname} name="dashboard-content" share="auto" enter="auto" default="none">
          {children}
        </ViewTransition>
      </main>
    </div>
  );
}
