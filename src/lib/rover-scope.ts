// Rover Agency A1: client-safe scope types and pure rules. The server helper (rover-scope.server.ts) is the only
// thing allowed to turn a scope input into database filters or owner columns.
import { z } from "zod";

/** Personal = today's behaviour (user_id, no org). Client = one client account (space) inside an agency org. */
export type Scope = { kind: "personal" } | { kind: "client"; orgId: string; spaceId: string };
export type ScopeAction = "read" | "create" | "edit" | "delete" | "move";
export type StaffRole = "owner" | "admin" | "manager" | "member";

/** Optional on every core server-function input; absent/null = personal. */
export const scopeInput = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid() }).nullable().optional();
export type ScopeInput = z.infer<typeof scopeInput>;

const RANK: Record<string, number> = { guest: 0, member: 1, manager: 2, admin: 3, owner: 4 };
/** Members create and edit; managers and above delete/archive and move. Guests can do nothing on core data in A1. */
export const SCOPE_NEEDS: Record<ScopeAction, number> = { read: 1, create: 1, edit: 1, delete: 2, move: 2 };

export function roleAllows(role: string | null | undefined, action: ScopeAction): boolean {
  return (RANK[role ?? ""] ?? 0) >= SCOPE_NEEDS[action];
}

export const PERSONAL: Scope = { kind: "personal" };

export function isClient(scope: Scope): scope is Extract<Scope, { kind: "client" }> {
  return scope.kind === "client";
}

/** Owner columns for an insert in this scope (user_id is always the acting user = the creator). */
export function scopedInsertValues(scope: Scope, userId: string) {
  return scope.kind === "client"
    ? { user_id: userId, org_id: scope.orgId, space_id: scope.spaceId }
    : { user_id: userId, org_id: null, space_id: null };
}

type Filterable = { eq: (c: string, v: string) => Filterable; is: (c: string, v: null) => Filterable };
/** Personal → own rows that belong to no org; client → that org + client space (whoever created them). */
export function applyScope<Q>(query: Q, scope: Scope, userId: string): Q {
  // Typed loosely on purpose: PostgREST builder generics are too deep to constrain here.
  const q = query as unknown as Filterable;
  return (scope.kind === "client"
    ? q.eq("org_id", scope.orgId).eq("space_id", scope.spaceId)
    : q.eq("user_id", userId).is("org_id", null)) as unknown as Q;
}

/** Stable text for idempotency keys and cache keys. */
export function scopeKey(scope: Scope): string {
  return scope.kind === "client" ? `client:${scope.spaceId}` : "personal";
}

/** For the UI: the scope the URL/localStorage asked for, as a server input (undefined = personal). */
export function toScopeInput(account: { orgId: string; spaceId: string } | null | undefined): ScopeInput {
  return account ? { orgId: account.orgId, spaceId: account.spaceId } : undefined;
}

/** The scope a stored row belongs to (org_id + space_id = client, otherwise personal). */
export function scopeOfRow(row: { org_id?: string | null; space_id?: string | null } | null | undefined): Scope {
  return row?.org_id && row.space_id ? { kind: "client" as const, orgId: row.org_id, spaceId: row.space_id } : PERSONAL;
}
