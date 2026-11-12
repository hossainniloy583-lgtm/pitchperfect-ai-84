import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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
