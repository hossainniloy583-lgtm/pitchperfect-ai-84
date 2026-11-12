import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { cleanTxtAnswer, normalizePortalDomain, portalTxtName, portalTxtValue } from "./agency-domains";

type Admin = SupabaseClient<Database>;
export type TxtResolver = (host: string) => Promise<string[]>;

export async function verifyAgencyDomain(admin: Admin, orgId: string, resolveTxt: TxtResolver) {
  const { data: row } = await admin.from("agency_portal_domains").select("*").eq("org_id", orgId).single();
  if (!row) throw new Error("Add a portal domain first.");
  const expected = portalTxtValue(row.verification_token);
  let found = false;
  try { found = (await resolveTxt(portalTxtName(row.domain))).map(cleanTxtAnswer).includes(expected); } catch { found = false; }
  const patch = { status: found ? "verified" as const : "pending" as const, verified_at: found ? new Date().toISOString() : null, last_checked_at: new Date().toISOString(), failure_reason: found ? null : "TXT record not found yet", updated_at: new Date().toISOString() };
  const { data, error } = await admin.from("agency_portal_domains").update(patch).eq("org_id", orgId).select("org_id,domain,verification_token,status,failure_reason,verified_at,last_checked_at,created_at,updated_at").single();
  if (error) throw error;
  return data;
}

export async function brandingForHost(admin: Admin, host: string | null | undefined, expectedOrgId?: string) {
  if (!host) return null;
  let domain: string;
  try { domain = normalizePortalDomain(host.split(":")[0] ?? ""); } catch { return null; }
  const { data: record } = await admin.from("agency_portal_domains").select("org_id,domain").eq("domain", domain).eq("status", "verified").maybeSingle();
  if (!record || (expectedOrgId && record.org_id !== expectedOrgId)) return null;
  const { data: org } = await admin.from("orgs").select("id,name,brand_color,brand_logo_path").eq("id", record.org_id).maybeSingle();
  if (!org) return null;
  let logoUrl: string | null = null;
  if (org.brand_logo_path) {
    const { data: signed } = await admin.storage.from("workspace-files").createSignedUrl(org.brand_logo_path, 600);
    logoUrl = signed?.signedUrl ?? null;
  }
  return { orgId: org.id, domain: record.domain, name: org.name, color: org.brand_color, logoUrl };
}
