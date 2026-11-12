import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizePortalDomain, type PortalDomain } from "./agency-domains";

const orgInput = z.object({ orgId: z.string().uuid() });
async function ownerGuard(context: { supabase: any; userId: string }, orgId: string) {
  const { orgGuard } = await import("./agency-clients.functions");
  await orgGuard(context, orgId, ["owner", "admin"]);
}
export const getAgencyPortalDomain = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await ownerGuard(context, data.orgId);
  const { data: row, error } = await context.supabase.from("agency_portal_domains").select("org_id,domain,verification_token,status,failure_reason,verified_at,last_checked_at,created_at,updated_at").eq("org_id", data.orgId).maybeSingle();
  if (error) throw error; return row;
});
export const saveAgencyPortalDomain = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ domain: z.string().max(300) })).handler(async ({ data, context }) => {
  await ownerGuard(context, data.orgId);
  const { enforceRateLimit } = await import("./rate-limit.server"); await enforceRateLimit(context.userId, "write", undefined, true);
  const domain = normalizePortalDomain(data.domain);
  const { data: existing } = await context.supabase.from("agency_portal_domains").select("domain,verification_token").eq("org_id", data.orgId).maybeSingle();
  const token = existing?.domain === domain ? existing.verification_token : crypto.randomUUID().replaceAll("-", "");
  const { data: row, error } = await context.supabase.rpc("agency_domain_command", { _action: "save", _data: { orgId: data.orgId, domain, token } });
  if (error) throw new Error(error.message.includes("duplicate") ? "Another agency already uses this domain." : error.message);
  return row as PortalDomain;
});
export const checkAgencyPortalDomain = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await ownerGuard(context, data.orgId);
  const { enforceRateLimit } = await import("./rate-limit.server"); await enforceRateLimit(context.userId, "write", undefined, true);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { verifyAgencyDomain } = await import("./agency-domains.server");
  const { dohTxtResolve } = await import("./link-preview.server");
  return verifyAgencyDomain(supabaseAdmin, data.orgId, dohTxtResolve);
});
export const removeAgencyPortalDomain = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  await ownerGuard(context, data.orgId);
  const { error } = await context.supabase.rpc("agency_domain_command", { _action: "remove", _data: data }); if (error) throw error; return { ok: true };
});
export const getHostAgencyBranding = createServerFn({ method: "GET" }).inputValidator((input: unknown) => z.object({ expectedOrgId: z.string().uuid().optional() }).parse(input ?? {})).handler(async ({ data }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { brandingForHost } = await import("./agency-domains.server");
  return brandingForHost(supabaseAdmin, getRequestHeader("host"), data.expectedOrgId);
});
