// Rover Agency A1: the ONE server-side scope helper. Every core server function resolves its optional scope input here.
// Personal = always the caller. Client = rover_scope_role for the caller (staff with access to that client space)
// plus the role the action needs. Client rows have no client-side write policies, so client writes use the service
// client only AFTER this check; reads keep the caller's RLS client (client_read policies) as defence in depth.
import { createServerOnlyFn } from "@tanstack/react-start";
import { applyScope, roleAllows, scopedInsertValues, scopeKey, type Scope, type ScopeAction, type ScopeInput } from "./rover-scope";
import type { UsageKind } from "./plans";

export { applyScope, scopedInsertValues, scopeKey, type Scope };

// Loosely typed on purpose: scoped queries cross tables and the generated builder types are too deep to instantiate.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any; rpc: (fn: string, args?: Record<string, unknown>) => any };
type Ctx = { supabase: unknown; userId: string };

export class ScopeError extends Error {}

export type Resolved = { scope: Scope; role: string | null; userId: string; read: Db; write: Db };

/** The browser's current account (x-rover-account), only inside a browser-initiated server-function request. */
const readRequestedAccount = createServerOnlyFn(async (): Promise<ScopeInput> => {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { ACCOUNT_HEADER, decodeAccountHeader } = await import("./account-current");
  return decodeAccountHeader(getRequestHeader(ACCOUNT_HEADER)) ?? null;
});

export async function requestedAccount(): Promise<ScopeInput> {
  try {
    return await readRequestedAccount();
  } catch {
    return null; // no request (cron, tests): Personal
  }
}

/**
 * input: explicit scope; null = Personal; undefined = the account the browser is currently in (request header).
 * Either way the caller's role on that client is re-checked here, so the header grants nothing by itself.
 */
export async function resolveScope(context: Ctx, inputArg: ScopeInput | undefined, action: ScopeAction = "read"): Promise<Resolved> {
  const user = context.supabase as Db;
  const input = inputArg === undefined ? await requestedAccount() : inputArg;
  if (!input) return { scope: { kind: "personal" }, role: null, userId: context.userId, read: user, write: user };
  // Archived clients are read-only, not invisible: reads use the staff/space predicate, while every write
  // continues through rover_scope_role, which returns null for an archived space.
  const { data: role, error } = action === "read"
    ? await (async () => {
        const [{ data: readable, error: readError }, { data: staffRole, error: roleError }] = await Promise.all([
          user.rpc("rover_scope_readable", { _org: input.orgId, _space: input.spaceId }),
          user.rpc("workspace_role", { _org: input.orgId }),
        ]);
        return { data: readable === true ? staffRole : null, error: readError ?? roleError };
      })()
    : await user.rpc("rover_scope_role", { _org: input.orgId, _space: input.spaceId });
  if (error || !role) throw new ScopeError("You don't have access to that client account.");
  if (!roleAllows(role as string, action)) throw new ScopeError("Your role on this client account can't do that.");
  const write = action === "read" ? user : ((await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as Db);
  return { scope: { kind: "client", orgId: input.orgId, spaceId: input.spaceId }, role: role as string, userId: context.userId, read: user, write };
}

/** Scope of an existing row (its org/space columns). */
export { scopeOfRow } from "./rover-scope";

/** Load one prospect inside the resolved scope or fail. Children of it can then be read/written in the same scope. */
export async function prospectInScope(r: Resolved, prospectId: string, columns = "*") {
  const { data } = await applyScope(r.read.from("prospects").select(columns).eq("id", prospectId), r.scope, r.userId).maybeSingle();
  if (!data) throw new Error("Prospect not found.");
  return data as unknown as Record<string, unknown> & { id: string };
}

/** The single credit seam: Personal uses the actor's plan; every org scope uses the org owner's pool. */
export async function chargeUsage<T>(scope: Scope, userId: string, kind: UsageKind, key: string, ref: string | null, work: () => Promise<{ charge: boolean; value: T }>): Promise<T> {
  const usage = await import("./usage.server");
  if (scope.kind === "personal") return usage.chargeOnce(userId, kind, key, ref, work);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: org, error } = await supabaseAdmin.from("orgs").select("created_by").eq("id", scope.orgId).single();
  if (error || !org?.created_by) throw new usage.UsageError("ledger");
  // The idempotency key stays unchanged across scopes: moving a prospect never makes one operation billable twice.
  return usage.chargeAgencyOnce({ actorId: userId, ownerId: org.created_by, orgId: scope.orgId, spaceId: scope.spaceId }, kind, key, ref, work);
}

/**
 * Background work (crons, runners) has no caller session: before acting in a client account, re-check that the
 * person who created the work is still staff on that client (never a guest) and the client is not archived.
 * Personal work is always allowed. Fails closed on any error.
 */
export async function creatorStillOnClient(scope: Scope, userId: string): Promise<boolean> {
  if (scope.kind !== "client") return true;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as Db;
    const [{ data: ok, error }, { data: space }] = await Promise.all([
      db.rpc("work_person_access", { _org: scope.orgId, _space: scope.spaceId, _user: userId, _allow_guest: false }),
      db.from("spaces").select("archived_at").eq("id", scope.spaceId).eq("org_id", scope.orgId).maybeSingle(),
    ]);
    return !error && ok === true && Boolean(space) && !(space as { archived_at: string | null }).archived_at;
  } catch {
    return false;
  }
}
