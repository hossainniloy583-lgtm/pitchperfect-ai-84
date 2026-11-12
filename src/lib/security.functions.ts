import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeAllowedDomains, ssoSessionAllowed } from "./org-sso";

const orgInput = z.object({ orgId: z.string().uuid() });
export type OrgSecurityStatus = {
  orgId: string; role: string; requireStaff2fa: boolean; requireGuest2fa: boolean; required: boolean; aal2: boolean;
};

export const getMfaGate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ orgId: z.string().uuid().optional() }).parse(input ?? {})).handler(async ({ data: input, context }) => {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { ACCOUNT_HEADER, decodeAccountHeader } = await import("./account-current");
  const account = decodeAccountHeader(getRequestHeader(ACCOUNT_HEADER));
  const orgId = input.orgId ?? account?.orgId ?? null;
  const aal2 = context.claims["aal"] === "aal2";
  if (!orgId) return { orgId: null, required: false, aal2 };
  const { data, error } = await context.supabase.rpc("org_security_command", { _action: "status", _data: { orgId } });
  if (error) throw error;
  return { orgId, required: Boolean((data as OrgSecurityStatus).required), aal2 };
});

export const getOrgSecurity = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  const { data: status, error } = await context.supabase.rpc("org_security_command", { _action: "status", _data: data });
  if (error) throw error;
  return status as OrgSecurityStatus;
});

export const saveOrgMfaRequirement = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ requireStaff2fa: z.boolean(), requireGuest2fa: z.boolean() })).handler(async ({ data, context }) => {
  const { error } = await context.supabase.rpc("org_security_command", { _action: "mfa", _data: data });
  if (error) throw error;
  return { ok: true };
});

export type OrgSsoStatus = { orgId: string; role: string; allowedDomains: string[]; autoJoin: boolean; ssoOnlyStaff: boolean; required: boolean; satisfied: boolean };
export const getOrgSso = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput).handler(async ({ data, context }) => {
  const { data: status, error } = await context.supabase.rpc("org_sso_command", { _action: "status", _data: data });
  if (error) throw error;
  return status as OrgSsoStatus;
});

export const saveOrgSso = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(orgInput.extend({ allowedDomains: z.array(z.string().max(253)).max(20), autoJoin: z.boolean(), ssoOnlyStaff: z.boolean() })).handler(async ({ data, context }) => {
  const allowedDomains = normalizeAllowedDomains(data.allowedDomains);
  if (data.autoJoin && !allowedDomains.length) throw new Error("Add an allowed email domain before enabling auto-join.");
  const { error } = await context.supabase.rpc("org_sso_command", { _action: "save", _data: { ...data, allowedDomains } });
  if (error) throw error;
  return { ok: true };
});

export const completeSignInPolicy = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: join, error: joinError } = await context.supabase.rpc("join_org_by_email_domain");
  if (joinError) throw joinError;
  const { data: memberships, error } = await context.supabase.from("members").select("org_id,role").eq("user_id", context.userId);
  if (error) throw error;
  for (const membership of memberships ?? []) {
    if (membership.role === "guest") continue;
    const { data: required, error: requiredError } = await context.supabase.rpc("org_sso_required", { _org: membership.org_id });
    if (requiredError) throw requiredError;
    if (!ssoSessionAllowed(required === true, context.claims["amr"])) return { allowed: false, reason: "This organization requires Google, Microsoft or SAML sign-in.", joinedOrgId: null };
  }
  const joined = join as { joined?: boolean; orgId?: string } | null;
  return { allowed: true, reason: null, joinedOrgId: joined?.joined ? joined.orgId ?? null : null };
});
