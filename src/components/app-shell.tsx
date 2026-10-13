import { listAgentIdentities } from "@/lib/brain.functions";
import { setIdentityOverrides } from "@/lib/agents/identity";
import { BookOpen, Bot } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { listCompletionNotices } from "@/lib/agents.functions";
import {
  LayoutDashboard,
  Users,
  Sparkles,
  MessageSquareQuote,
  Settings,
  Gauge,
  Menu,
  LogOut,
  CreditCard,
  Radar,
  UserRound,
  ChevronsLeft,
  ChevronsRight,
  KanbanSquare,
  Briefcase,
  Lock,
  ChevronDown,
} from "lucide-react";
import { hasFeature, type Feature } from "@/lib/plans";
import { supabase } from "@/integrations/supabase/client";
import { getMyContext } from "@/lib/profile.functions";
import { getLeadUsage } from "@/lib/leads.functions";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Logo } from "@/components/brand";
import { cn } from "@/lib/utils";

function useIdentitySync() {
  const { data } = useQuery({ queryKey: ["agent-identities"], queryFn: () => listAgentIdentities(), staleTime: 30 * 60_000 });
  useEffect(() => { if (data) setIdentityOverrides(data); }, [data]);
}

export function useMyContext() {
  return useQuery({ queryKey: ["me"], queryFn: () => getMyContext() });
}

const mainNav = [
  { to: "/dashboard", label: "Work Desk", icon: LayoutDashboard },
  { to: "/leads", label: "Discover", icon: Radar },
  { to: "/prospects", label: "Prospects", icon: Users },
  { to: "/pipeline", label: "Clients / Pipeline", icon: KanbanSquare, feature: "pipeline" },
] as const;

const secondaryNav = [
  { to: "/knowledge", label: "Knowledge", icon: BookOpen },
  { to: "/team", label: "Team", icon: Bot },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({
  children,
  title,
  subtitle,
  actions,
}: {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { data } = useMyContext();
  useIdentitySync();
  const { data: leadUsage } = useQuery({ queryKey: ["lead-usage"], queryFn: () => getLeadUsage() });
  const { data: notices } = useQuery({ queryKey: ["mission-notices"], queryFn: () => listCompletionNotices(), refetchInterval: 45_000, refetchIntervalInBackground: false });
  useEffect(() => {
    for (const m of notices ?? []) {
      toast.success("Mission completed", {
        id: `mission-${m.id}`,
        description: `Rover Team finished "${m.title}". Outputs are waiting for your approval.`,
        duration: 15_000,
        action: { label: "Open", onClick: () => navigate({ to: "/prospects/$id/agents/$missionId", params: { id: m.prospect_id, missionId: m.id } }) },
      });
    }
  }, [notices, navigate]);

  useEffect(() => {
    if (data?.profile && data.profile.onboarded === false && pathname !== "/onboarding") {
      navigate({ to: "/onboarding" });
    }
  }, [data, pathname, navigate]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const sidebar = (
    <SidebarContent
      collapsed={collapsed}
      pathname={pathname}
      usage={data?.usage}
      leadUsage={leadUsage}
      plan={data?.plan ?? "Free"}
      planNote={data?.planSource && data.planSource !== "subscription" ? (data.planSource === "admin" ? "admin test access" : "temporary") : null}
      name={data?.profile?.full_name || data?.profile?.email || "Account"}
      email={data?.profile?.email ?? ""}
    />
  );

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className={cn(
          "hidden shrink-0 border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:block",
          collapsed ? "w-[72px]" : "w-60",
        )}
      >
        <div className="sticky top-0 flex h-screen flex-col">{sidebar}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-background/85 px-4 py-3 backdrop-blur-md sm:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu className="size-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 bg-sidebar p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <div className="flex h-full flex-col">
                <SidebarContent
                  collapsed={false}
                  pathname={pathname}
                  usage={data?.usage}
                  leadUsage={leadUsage}
                  plan={data?.plan ?? "Free"}
      planNote={data?.planSource && data.planSource !== "subscription" ? (data.planSource === "admin" ? "admin test access" : "temporary") : null}
                  name={data?.profile?.full_name || data?.profile?.email || "Account"}
                  email={data?.profile?.email ?? ""}
                />
              </div>
            </SheetContent>
          </Sheet>

          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </Button>

          <div className="min-w-0 flex-1">
            {title ? (
              <>
                <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
                {subtitle ? (
                  <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
                ) : null}
              </>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>

        <main className="app-main relative flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <div className="app-aura" aria-hidden />
          <div key={pathname} className="page-enter relative mx-auto w-full max-w-6xl">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

function SidebarContent({
  collapsed,
  pathname,
  usage,
  leadUsage,
  plan,
  planNote,
  name,
  email,
}: {
  collapsed: boolean;
  pathname: string;
  usage?: { analyses_used: number; analysis_limit: number } | undefined;
  leadUsage?: { used: number; limit: number } | undefined;
  plan: string;
  planNote?: string | null;
  name: string;
  email: string;
}) {
  const navigate = useNavigate();

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  }

  const used = usage?.analyses_used ?? 0;
  const limit = usage?.analysis_limit ?? 10;

  return (
    <>
      <div className="flex h-16 items-center gap-2.5 px-4">
        <Logo className={collapsed ? "h-8" : "h-10"} />
      </div>

      <nav className="flex-1 space-y-1 px-3" aria-label="Sidebar">
        {mainNav.map((item) => (
          <NavItem
            key={item.to}
            {...item}
            locked={"feature" in item ? !hasFeature(plan, item.feature as Feature) : false}
            collapsed={collapsed}
            pathname={pathname}
          />
        ))}
        <div className="my-3 h-px bg-sidebar-border" />
        {secondaryNav.map((item) => (
          <NavItem key={item.to} {...item} collapsed={collapsed} pathname={pathname} />
        ))}
        {!collapsed && <details className="group"><summary className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-sidebar-accent"><ChevronDown className="size-4" /> More</summary><div className="ml-3 space-y-1 border-l border-sidebar-border pl-2"><NavItem to="/outreach" label="Outreach drafts" icon={MessageSquareQuote} collapsed={false} pathname={pathname} /><NavItem to="/agency" label="Agency" icon={Briefcase} collapsed={false} pathname={pathname} locked={!hasFeature(plan, "agency_workflow")} /><NavItem to="/usage" label="Usage" icon={Gauge} collapsed={false} pathname={pathname} /></div></details>}
      </nav>

      {!collapsed && (
        <div className="mx-3 mb-3 rounded-lg border border-sidebar-border bg-secondary p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium" title={planNote ? `Using ${plan} limits (${planNote}); see Usage for details` : undefined}>{plan} plan{planNote ? ` · ${planNote}` : ""}</span>
            <span className="text-muted-foreground">
              {used} / {limit}
            </span>
          </div>
          <Progress value={limit ? (used / limit) * 100 : 0} className="mt-2 h-1.5" />
           <p className="mt-2 text-xs text-muted-foreground">analyses this month · {Math.max(limit - used, 0)} left</p>
           <p className="mt-1 text-xs text-muted-foreground">Lead reveals: {leadUsage ? `${Math.max(leadUsage.limit - leadUsage.used, 0)} / ${leadUsage.limit} left` : "loading…"}</p>
        </div>
      )}

      <div className="border-t border-sidebar-border p-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
             <Button variant="ghost"
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-sidebar-accent"
              aria-label="Account menu"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                {name.slice(0, 1).toUpperCase()}
              </span>
              {!collapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{email}</span>
                </span>
              )}
             </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            <DropdownMenuItem asChild>
              <Link to="/settings">
                <UserRound className="size-4" /> Account
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/settings">
                <CreditCard className="size-4" /> Billing
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOut}>
              <LogOut className="size-4" /> Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}

function NavItem({
  to,
  label,
  icon: Icon,
  collapsed,
  pathname,
  locked,
}: {
  to: string;
  label: string;
  locked?: boolean;
  icon: typeof Users;
  collapsed: boolean;
  pathname: string;
}) {
  const active = pathname === to || (to !== "/dashboard" && pathname.startsWith(`${to}/`));
  return (
    <Link
      to={to}
      title={collapsed ? label : undefined}
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
        collapsed && "justify-center px-2",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {!collapsed && <span className="flex-1 truncate">{label}</span>}
      {!collapsed && locked && <Lock className="size-3 shrink-0 opacity-60" aria-label="Upgrade required" />}
    </Link>
  );
}
