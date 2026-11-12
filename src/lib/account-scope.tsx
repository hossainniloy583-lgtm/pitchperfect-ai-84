// Agency A1: which account (Personal or one client account) the screens show. Stored in the URL
// (?account=<spaceId>&account_org=<orgId>) and in localStorage. The server always re-checks access; the UI
// only decides what to ask for. Users with no org never see the switcher and always get Personal.
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, User } from "lucide-react";
import { listAgencyAccounts, type AgencyAccount } from "@/lib/agency-scope.functions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { ACCOUNT_STORE as STORE } from "@/lib/account-current";
type Stored = { orgId: string; spaceId: string } | null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readStored(): Stored {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as Stored;
    return v && UUID.test(v.orgId) && UUID.test(v.spaceId) ? v : null;
  } catch { return null; }
}
function writeStored(v: Stored) {
  try { if (v) window.localStorage.setItem(STORE, JSON.stringify(v)); else window.localStorage.removeItem(STORE); } catch { /* private mode */ }
}

export function useAgencyAccounts() {
  return useQuery({ queryKey: ["agency-accounts"], queryFn: () => listAgencyAccounts(), staleTime: 60_000 });
}

/**
 * The current scope. `ready` is false until browser storage has been read, so screens never flash
 * personal data before switching. A URL naming an account you can't access is passed through so the
 * server refuses it (`denied` = it isn't in your switcher).
 */
export function useAccountScope() {
  const search = useRouterState({ select: (s) => s.location.search as Record<string, unknown> });
  const urlSpace = typeof search["account"] === "string" && UUID.test(search["account"]) ? (search["account"] as string) : null;
  const urlOrg = typeof search["account_org"] === "string" && UUID.test(search["account_org"]) ? (search["account_org"] as string) : null;
  const [stored, setStored] = useState<Stored>(null);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setStored(readStored()); setHydrated(true); }, []);
  const { data, isSuccess } = useAgencyAccounts();
  const accounts = data?.accounts ?? [];

  const fromUrl = urlSpace && urlOrg ? { orgId: urlOrg, spaceId: urlSpace } : null;
  // A remembered account you lost access to silently falls back to Personal; a URL one is refused by the server.
  const storedOk = stored && isSuccess && accounts.some((a) => a.spaceId === stored.spaceId && a.orgId === stored.orgId) ? stored : null;
  const requested = fromUrl ?? storedOk;
  const account = requested ? accounts.find((a) => a.spaceId === requested.spaceId && a.orgId === requested.orgId) ?? null : null;
  const scope: { orgId: string; spaceId: string } | null = requested ? { orgId: requested.orgId, spaceId: requested.spaceId } : null;
  // An accessible account opened by link is remembered, so following links inside the app (which don't
  // carry ?account=) stays in that account instead of falling back to Personal.
  // A remembered account you no longer have is forgotten, so requests stop asking for it.
  useEffect(() => { if (stored && isSuccess && !storedOk) { writeStored(null); setStored(null); } }, [stored, isSuccess, storedOk]);
  const remember = fromUrl && account && (stored?.spaceId !== fromUrl.spaceId || stored?.orgId !== fromUrl.orgId) ? fromUrl : null;
  useEffect(() => { if (remember) { writeStored(remember); setStored(remember); } }, [remember?.spaceId, remember?.orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = hydrated && (isSuccess || (!fromUrl && !stored));
  return {
    scope, account, accounts, ready, hasOrgs: (data?.orgs.length ?? 0) > 0,
    denied: Boolean(fromUrl && isSuccess && !account),
    key: scope ? `client:${scope.spaceId}` : "personal",
  };
}

export function AccountDot({ color, className = "" }: { color: string | null | undefined; className?: string }) {
  return <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full border border-border ${color ? "" : "bg-muted-foreground/40"} ${className}`} style={color ? { backgroundColor: color } : undefined} />;
}

/** Header switcher: Personal + every account you're staff on. Hidden entirely for users with no org. */
export function AccountSwitcher() {
  const { account, accounts, hasOrgs, denied, scope } = useAccountScope();
  const navigate = useNavigate();
  const qc = useQueryClient();
  if (!hasOrgs) return null;
  const choose = async (a: AgencyAccount | null) => {
    writeStored(a ? { orgId: a.orgId, spaceId: a.spaceId } : null);
    await navigate({
      to: ".",
      search: ((prev: Record<string, unknown>) => {
        const next = { ...prev };
        delete next["account"]; delete next["account_org"];
        return a ? { ...next, account: a.spaceId, account_org: a.orgId } : next;
      }) as never,
      replace: true,
    });
    // Drop the previous account's cache entirely, then refetch what's on screen in the new account.
    qc.removeQueries({ type: "inactive" });
    await qc.resetQueries();
  };
  // Archived clients stay openable by a direct read-only link, but are hidden from the switcher by default.
  const visibleAccounts = accounts.filter((a) => !a.archived);
  const orgNames = [...new Set(visibleAccounts.map((a) => a.orgName))];
  const label = denied ? "No access" : account ? `Client: ${account.name}` : "Personal";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-56 gap-2" aria-label={`Account: ${label}`}>
          {account ? <AccountDot color={account.color} /> : <User className="size-3.5" />}
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onSelect={() => void choose(null)}>
          <User className="size-3.5" /> <span className="flex-1">Personal</span> {!scope && <Check className="size-3.5" />}
        </DropdownMenuItem>
        {orgNames.map((org) => (
          <div key={org}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">{org}</DropdownMenuLabel>
            {visibleAccounts.filter((a) => a.orgName === org).map((a) => (
              <DropdownMenuItem key={a.spaceId} onSelect={() => void choose(a)}>
                <AccountDot color={a.color} /> <span className="flex-1 truncate">{a.name}</span>
                {account?.spaceId === a.spaceId && <Check className="size-3.5" />}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Shown in place of data when the URL names an account you can't access. */
export function AccountDenied() {
  return (
    <div role="alert" className="rounded-xl border border-border bg-card p-6 text-sm">
      <p className="font-medium">You don't have access to this account.</p>
      <p className="mt-1 text-muted-foreground">Choose Personal or one of your client accounts from the account menu.</p>
    </div>
  );
}

/** Every AppShell page: a link to an account you can't access shows the no-access page instead of any data. */
export function AccountGate({ children }: { children: ReactNode }) {
  const { denied } = useAccountScope();
  return denied ? <AccountDenied /> : <>{children}</>;
}

/** For record pages: the record exists but isn't in the account you're viewing (or you can't open it). */
export function NotInAccount({ what = "record" }: { what?: string }) {
  return (
    <div role="alert" className="rounded-xl border border-border bg-card p-6 text-sm">
      <p className="font-medium">This {what} isn't in the current account.</p>
      <p className="mt-1 text-muted-foreground">It may belong to another account, or you may not have access. Switch accounts from the account menu at the top.</p>
    </div>
  );
}
