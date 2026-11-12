import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  LayoutDashboard,
  Bot,
  ShieldCheck,
  ScrollText,
  KanbanSquare,
  FolderOpen,
  Radar,
  Users,
  BookOpen,
  Settings,
  ChevronDown,
  Menu,
  LogOut,
  CreditCard,
  Gauge,
  Briefcase,
  MessageSquareQuote,
  Building2,
  Check,
  ArrowUpRight,
  Lock,
} from "lucide-react";
import { listAgentIdentities } from "@/lib/brain.functions";
import { setIdentityOverrides } from "@/lib/agents/identity";
import { listCompletionNotices } from "@/lib/agents.functions";
import { getAgencyData } from "@/lib/agency.functions";
import { AccountGate, AccountSwitcher } from "@/lib/account-scope";
import { readCurrentAccount } from "@/lib/account-current";
import { listWorkspaceOrgs } from "@/lib/workspaces.functions";
import { hasFeature, type Feature } from "@/lib/plans";
import { supabase } from "@/integrations/supabase/client";
import { getMyContext } from "@/lib/profile.functions";
import { getLeadUsage } from "@/lib/leads.functions";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Logo } from "@/components/brand";
import { cn } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { courtAttention } from "@/lib/court-phase3.functions";
import { getPortalAccess } from "@/lib/portal.functions";
import { getMfaGate } from "@/lib/security.functions";

function useIdentitySync() {
  const { data } = useQuery({
    queryKey: ["agent-identities"],
    queryFn: () => listAgentIdentities(),
    staleTime: 30 * 60_000,
  });
  useEffect(() => {
    if (data) setIdentityOverrides(data);
  }, [data]);
}

export function useMyContext() {
  return useQuery({ queryKey: ["me"], queryFn: () => getMyContext() });
}

const mainNav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/team", label: "Rover Teams", icon: Bot },
  { to: "/verifier", label: "Verifier court", icon: ShieldCheck },
  { to: "/pipeline", label: "Pipeline", icon: KanbanSquare, feature: "pipeline" },
  { to: "/workspace", label: "Workspace", icon: FolderOpen },
] as const;
const tools = [
  { to: "/leads", label: "Discover", icon: Radar },
  { to: "/prospects", label: "Prospects", icon: Users },
  { to: "/knowledge", label: "Knowledge", icon: BookOpen },
  { to: "/outreach", label: "Outreach drafts", icon: MessageSquareQuote },
  { to: "/agency", label: "Clients", icon: Briefcase, feature: "agency_workflow" },
  { to: "/usage", label: "Usage", icon: Gauge },
  { to: "/audit", label: "Audit", icon: ScrollText },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell(props: { children: ReactNode; title?: string; subtitle?: string; actions?: ReactNode }) {
  const pathname = useRouterState({ select: state => state.location.pathname });
  const requestedOrgId = readCurrentAccount()?.orgId ?? null;
  const mfa = useQuery({ queryKey: ["mfa-gate", requestedOrgId], queryFn: () => getMfaGate({ data: { orgId: requestedOrgId ?? undefined } }), staleTime: 0 });
  const enrollmentRequired = Boolean(mfa.data?.required && !mfa.data.aal2);
  const { data, isPending, error } = useQuery({ queryKey: ["portal-access"], queryFn: () => getPortalAccess(), staleTime: 0, enabled: !enrollmentRequired });
  if (mfa.isPending || mfa.isRefetching) return <div className="app-theme min-h-screen bg-background" />;
  if (mfa.error) return <div className="app-theme min-h-screen bg-background p-6 text-foreground">Security status is unavailable. Please refresh.</div>;
  // Do not wait on org-scoped access queries that the server deliberately rejects at AAL1.
  if (enrollmentRequired && pathname !== "/settings") return <Navigate to="/settings" search={{ tab: "security" }} replace />;
  if (enrollmentRequired) return <div className="app-theme min-h-screen bg-background px-4 py-8 text-foreground sm:px-6"><main className="mx-auto max-w-3xl"><h1 className="mb-1 text-2xl font-semibold">Security</h1><p className="mb-6 text-sm text-muted-foreground">Two-factor verification required</p>{props.children}</main></div>;
  if (!enrollmentRequired && isPending) return <div className="app-theme min-h-screen bg-background" />;
  if (!enrollmentRequired && error) return <div className="app-theme min-h-screen bg-background p-6 text-foreground">Workspace access is unavailable. Please refresh.</div>;
  if (data?.guest) return <Navigate to="/portal" replace />;
  return <InternalAppShell {...props} />;
}

function InternalAppShell({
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const workspaceId = useRouterState({
    select: (s) => (s.location.search as { workspace?: string }).workspace,
  });
  const orgId = useRouterState({ select: (s) => (s.location.search as { org?: string }).org });
  const { data } = useMyContext();
  const attention = useServerFn(courtAttention);
  const { data: courtCount } = useQuery({ queryKey: ["court-attention"], queryFn: () => attention(), refetchInterval: 30000 });
  useIdentitySync();
  const plan = data?.plan ?? "Free";
  const { data: agency } = useQuery({
    queryKey: ["agency"],
    queryFn: () => getAgencyData(),
    enabled: hasFeature(plan, "agency_workflow"),
  });
  const { data: orgs } = useQuery({
    queryKey: ["workspace-orgs"],
    queryFn: () => listWorkspaceOrgs(),
  });
  const { data: leadUsage } = useQuery({ queryKey: ["lead-usage"], queryFn: () => getLeadUsage() });
  const { data: notices } = useQuery({
    queryKey: ["mission-notices"],
    queryFn: () => listCompletionNotices(),
    refetchInterval: 45_000,
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    for (const m of notices ?? [])
      toast.success("Mission completed", {
        id: `mission-${m.id}`,
        description: `Rover Team finished "${m.title}". Outputs are waiting for your approval.`,
        duration: 15_000,
        action: {
          label: "Open",
          onClick: () =>
            m.prospect_id ? navigate({
              to: "/prospects/$id/agents/$missionId",
              params: { id: m.prospect_id, missionId: m.id },
            }) : navigate({to:"/team"}),
        },
      });
  }, [notices, navigate]);
  useEffect(() => {
    if (
      data?.profile &&
      data.profile.onboarded === false &&
      pathname !== "/onboarding" &&
      pathname !== "/workspace"
    )
      navigate({ to: "/onboarding" });
  }, [data, pathname, navigate]);
  useEffect(() => {
    if (window.sessionStorage.getItem("rover-pending-invite")) navigate({ to: "/join" });
  }, [navigate]);
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, workspaceId]);
  const used = data?.usage?.analyses_used ?? 0;
  const limit = data?.usage?.analysis_limit;
  const name = data?.profile?.full_name || data?.profile?.email || "Account";
  const workspaceName =
    pathname === "/workspace"
      ? (orgs?.find((o) => o.id === orgId)?.name ?? orgs?.[0]?.name ?? "Shared workspace")
      : (agency?.workspaces.find((w) => w.id === workspaceId)?.name ?? "My workspace");
  const planNote =
    data?.planSource === "admin"
      ? "Admin test access"
      : data?.planSource === "override"
        ? "Temporary access"
        : null;

  const switcher = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="h-12 w-full justify-start gap-2.5 rounded-lg border-sidebar-border bg-sidebar text-sidebar-foreground"
          aria-label="Switch workspace"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-accent text-primary">
            <Building2 className="size-4" />
          </span>
          <span className="min-w-0 flex-1 truncate text-left text-sm">{workspaceName}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="app-theme w-64" align="start">
        <DropdownMenuItem onSelect={() => navigate({ to: "/pipeline", search: {} })}>
          <Building2 className="size-4" /> My workspace
          {!workspaceId && pathname !== "/workspace" && <Check className="ml-auto size-4" />}
        </DropdownMenuItem>
        {orgs?.map((o) => (
          <DropdownMenuItem
            key={o.id}
            onSelect={() => navigate({ to: "/workspace", search: { org: o.id } })}
          >
            <Users className="size-4" />
            <span className="truncate">{o.name}</span>
            {pathname === "/workspace" && orgId === o.id && <Check className="ml-auto size-4" />}
          </DropdownMenuItem>
        ))}
        {agency?.workspaces.map((w) => (
          <DropdownMenuItem
            key={w.id}
            onSelect={() => navigate({ to: "/pipeline", search: { workspace: w.id } })}
          >
            <Building2 className="size-4" />
            <span className="truncate">{w.name}</span>
            {workspaceId === w.id && <Check className="ml-auto size-4" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate({ to: "/workspace" })}>
          Shared workspaces
          <ArrowUpRight className="ml-auto size-4" />
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate({ to: "/agency" })}>
          Client pipelines
          <ArrowUpRight className="ml-auto size-4" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const navigation = (
    <>
      <p className="shell-label mb-3 px-3 text-muted-foreground">Workspace</p>
      <nav className="space-y-1" aria-label="Main navigation">
        {mainNav.map((item) => (
          <NavItem
            key={item.to}
            {...item}
            pathname={pathname}
            badge={item.to === "/verifier" && (courtCount?.count ?? 0) > 0 ? <span aria-label={`${courtCount?.count} court decisions`} className="rounded-md bg-secondary px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">{courtCount?.count}</span> : undefined}
            locked={"feature" in item && !hasFeature(plan, item.feature as Feature)}
          />
        ))}
      </nav>
      <p className="shell-label mt-8 mb-3 px-3 text-muted-foreground">Tools & account</p>
      <nav className="space-y-1" aria-label="Tools and account">
        {tools.map((item) => (
          <NavItem
            key={item.to}
            {...item}
            pathname={pathname}
            locked={"feature" in item && !hasFeature(plan, item.feature as Feature)}
          />
        ))}
      </nav>
    </>
  );
  const account = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-auto w-full justify-start gap-3 px-2 py-2"
          aria-label="Account menu"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-medium text-primary">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 text-left">
            <span className="block truncate text-sm font-medium">{name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {data?.profile?.email}
            </span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="app-theme w-52" align="start">
        <DropdownMenuItem asChild>
          <Link to="/settings">
            <Settings className="size-4" />
            Account settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/usage">
            <CreditCard className="size-4" />
            Plan & usage
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await supabase.auth.signOut();
            navigate({ to: "/login" });
          }}
        >
          <LogOut className="size-4" />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="app-theme app-shell min-h-screen bg-background text-foreground">
      <aside className="shell-sidebar border-r border-sidebar-border bg-sidebar">
        <Link to="/dashboard" className="flex h-24 items-center px-6" aria-label="Rover dashboard">
          <Logo className="h-11" />
        </Link>
        <div className="px-4 pb-7">{switcher}</div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">{navigation}</div>
        <div className="px-4 pb-4">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="shell-label text-primary">{plan} plan</span>
              <Link
                to="/usage"
                aria-label="View plan usage"
                className="text-muted-foreground hover:text-primary"
              >
                <ArrowUpRight className="size-4" />
              </Link>
            </div>
            {planNote && <p className="mt-1 text-xs text-muted-foreground">{planNote}</p>}
            <div className="mt-4 flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Analyses used</span>
              <span className="tabular-nums">
                {used.toLocaleString()} / {limit?.toLocaleString() ?? "—"}
              </span>
            </div>
            <Progress
              value={limit ? Math.min(100, (used / limit) * 100) : 0}
              className="mt-2 h-1.5"
            />
            <div className="mt-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Lead reveals left</span>
              <span className="tabular-nums">
                {leadUsage ? Math.max(0, leadUsage.limit - leadUsage.used).toLocaleString() : "—"}
              </span>
            </div>
          </div>
          <div className="mt-4 border-t border-border pt-3">{account}</div>
        </div>
      </aside>
      <div className="shell-main min-w-0">
        <div className="shell-mobile-bar sticky top-0 z-40 border-b border-border bg-sidebar">
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
            <Link to="/dashboard" aria-label="Rover dashboard">
              <Logo className="h-8" />
            </Link>
            <div className="w-full min-w-0 max-w-64 justify-self-end">{switcher}</div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <Menu className="size-5" />
            </Button>
          </div>
          {mobileOpen && (
            <div
              id="mobile-navigation"
              className="max-h-[70dvh] overflow-y-auto border-t border-border px-4 py-5"
            >
              {navigation}
              <div className="mt-5 border-t border-border pt-3">{account}</div>
              <Button asChild variant="outline" className="mt-3 w-full">
                <Link to="/usage">{plan} plan · View usage</Link>
              </Button>
            </div>
          )}
        </div>
        <header className="shell-page-header grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-b border-border px-4 py-6 sm:px-8">
          <div className="min-w-0">
            <p className="shell-label mb-2 text-muted-foreground">
              Rover / {mainNav.find((n) => pathname === n.to)?.label ?? "Workspace"}
            </p>
            {title && <h1 className="break-words text-2xl font-semibold leading-tight">{title}</h1>}
            {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          <div className="shell-actions flex max-w-full flex-wrap items-center justify-end gap-2">
            <AccountSwitcher />
            {actions}
          </div>
        </header>
        <main className="app-main min-w-0 px-4 py-6 sm:px-8 sm:py-8">
          <div key={pathname} className="page-enter mx-auto w-full min-w-0 max-w-[1440px]">
            <AccountGate>{children}</AccountGate>
          </div>
        </main>
      </div>
    </div>
  );
}

function NavItem({
  to,
  label,
  icon: Icon,
  pathname,
  locked,
  badge,
}: {
  to: string;
  label: string;
  icon: typeof Users;
  pathname: string;
  locked?: boolean;
  badge?: ReactNode;
}) {
  const active = pathname === to || (to !== "/dashboard" && pathname.startsWith(`${to}/`));
  return (
    <Button
      asChild
      variant="ghost"
      className={cn(
        "h-11 w-full justify-start gap-3 rounded-lg px-3 text-sm font-medium",
        active
          ? "bg-accent text-primary hover:bg-accent hover:text-primary"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      <Link to={to} aria-current={active ? "page" : undefined}>
        <Icon className="size-[18px] shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {badge}
        {locked && <Lock className="size-3 shrink-0 opacity-60" aria-label="Upgrade required" />}
      </Link>
    </Button>
  );
}
