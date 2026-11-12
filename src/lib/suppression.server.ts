import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Scope } from "./rover-scope";
import { matchSuppression, type SuppressionEntry, type SuppressionReason } from "./suppression";

type Db = SupabaseClient<Database>;

export async function sha256Text(value: string) {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function entriesFor(db: Db, scope: Scope, userId: string) {
  let query = db.from("suppression_entries").select("id,kind,value_hash,display,org_id,space_id,created_by,created_at");
  if (scope.kind === "personal") query = query.eq("user_id", userId).is("org_id", null).is("space_id", null);
  else query = query.eq("org_id", scope.orgId).or(`space_id.is.null,space_id.eq.${scope.spaceId}`);
  const { data, error } = await query.limit(5000);
  if (error) throw new Error("Suppression list is unavailable");
  return (data ?? []) as SuppressionEntry[];
}

export async function suppressionReason(db: Db, scope: Scope, userId: string, input: { email?: string | null; domain?: string | null }): Promise<SuppressionReason | null> {
  const [entries, emailHash] = await Promise.all([entriesFor(db, scope, userId), input.email ? sha256Text(input.email) : null]);
  return matchSuppression(entries, { ...input, emailHash }, scope);
}

export async function annotateSuppressions<T extends { email?: string | null; company_domain?: string | null; company_website?: string | null }>(db: Db, scope: Scope, userId: string, rows: T[]) {
  const entries = await entriesFor(db, scope, userId);
  return Promise.all(rows.map(async row => ({
    ...row,
    suppression_reason: await matchSuppression(entries, { email: row.email, domain: row.company_domain ?? row.company_website, emailHash: row.email ? await sha256Text(row.email) : null }, scope),
  })));
}

export async function assertNotSuppressed(db: Db, scope: Scope, userId: string, input: { email?: string | null; domain?: string | null }) {
  const reason = await suppressionReason(db, scope, userId, input);
  if (reason) throw new Error(`Suppressed: contact is on the ${reason}.`);
}

export async function assertProspectNotSuppressed(db: Db, scope: Scope, userId: string, prospectId: string) {
  const orgId = scope.kind === "client" ? scope.orgId : null;
  const spaceId = scope.kind === "client" ? scope.spaceId : null;
  const { error } = await db.rpc("suppression_assert_prospect", { _user: userId, _org: orgId, _space: spaceId, _prospect: prospectId } as never);
  if (error) throw new Error(error.message);
}
