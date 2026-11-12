import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SecurityReview } from "./security-review";

const input = z.object({ orgId: z.string().uuid() });
type Context = { supabase: any; userId: string }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function authorize(context: Context, orgId: string) {
  const { data: role, error } = await context.supabase.rpc("workspace_role", { _org: orgId });
  if (error || !["owner", "admin"].includes(role)) throw new Error("Owner or admin required");
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, "write", undefined, true);
}

export const getSecurityReview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(input).handler(async ({ data, context }) => {
  await authorize(context, data.orgId);
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const [org, settings, suppression, keys, webhooks] = await Promise.all([
    context.supabase.from("orgs").select("id,name").eq("id", data.orgId).single(),
    context.supabase.from("org_settings").select("require_staff_2fa,require_guest_2fa,sso_only_staff,sso_auto_join,allowed_email_domains,audit_retention_days,sync_log_retention_days,notification_retention_days,report_link_retention_days").eq("org_id", data.orgId).maybeSingle(),
    admin.from("suppression_entries").select("id", { count: "exact", head: true }).eq("org_id", data.orgId),
    admin.from("org_api_keys").select("id", { count: "exact", head: true }).eq("org_id", data.orgId).is("revoked_at", null),
    admin.from("org_webhook_endpoints").select("id", { count: "exact", head: true }).eq("org_id", data.orgId).is("disabled_at", null),
  ]);
  if (org.error || settings.error || suppression.error || keys.error || webhooks.error) throw new Error("Security review unavailable");
  const s = settings.data;
  const review: SecurityReview = {
    orgId: data.orgId,
    orgName: org.data.name,
    generatedAt: new Date().toISOString(),
    staff2fa: s?.require_staff_2fa ?? false,
    guest2fa: s?.require_guest_2fa ?? false,
    ssoOnlyStaff: s?.sso_only_staff ?? false,
    ssoAutoJoin: s?.sso_auto_join ?? false,
    allowedDomainCount: s?.allowed_email_domains?.length ?? 0,
    retention: { auditDays: s?.audit_retention_days ?? 365, syncLogDays: s?.sync_log_retention_days ?? 90, notificationDays: s?.notification_retention_days ?? 90, reportLinkDays: s?.report_link_retention_days ?? 30 },
    suppressionCount: suppression.count ?? 0,
    apiKeyCount: keys.count ?? 0,
    webhookCount: webhooks.count ?? 0,
    hubspotTokenEncryption: Boolean(process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"]),
    telegramConfigured: Boolean(process.env["TELEGRAM_BOT_TOKEN"]),
  };
  return review;
});

export const auditSecurityReviewExport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(input).handler(async ({ data, context }) => {
  await authorize(context, data.orgId);
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const { error } = await admin.from("org_audit_events").insert({ org_id: data.orgId, actor_id: context.userId, action: "security_review.exported", target_type: "org", target_id: data.orgId, metadata: { format: "pdf" } });
  if (error) throw new Error("Could not audit the export");
  return { ok: true };
});
