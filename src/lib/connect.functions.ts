import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SHARE_EVENTS } from "./connect";

const uuid = z.string().uuid();
function checked<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
async function limit(userId: string) {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, "write", undefined, true);
}

/** Caller-own sharing settings plus the channels they may share into (non-guest, non-DM, member, not archived). */
export const getConnectSettings = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string }) => z.object({ orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const [share, org, notify, role, channels] = await Promise.all([
      sb.from("update_shares").select("org_id,channel_id,events,include_deal_value,enabled").eq("user_id", context.userId).maybeSingle(),
      sb.from("org_settings").select("link_previews").eq("org_id", data.orgId).maybeSingle(),
      sb.from("notification_settings").select("daily_brief").eq("user_id", context.userId).maybeSingle(),
      sb.from("members").select("role").eq("org_id", data.orgId).eq("user_id", context.userId).maybeSingle(),
      sb.from("channels").select("id,name,kind,archived_at").eq("org_id", data.orgId).in("kind", ["public", "private"]).is("archived_at", null).order("name").limit(200),
    ]);
    const myRole = checked(role)?.role ?? null;
    if (!myRole) throw new Error("You are not a member of this organization.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const candidates = myRole === "guest" ? [] : checked(channels) ?? [];
    const allowed = await Promise.all(candidates.map(async c => ((await supabaseAdmin.rpc("share_channel_allowed", { _user: context.userId, _channel: c.id })).data === true ? c : null)));
    return {
      role: myRole,
      share: checked(share),
      channels: allowed.filter((c): c is NonNullable<typeof c> => Boolean(c)).map(c => ({ id: c.id, name: c.name, kind: c.kind })),
      linkPreviews: checked(org)?.link_previews ?? true,
      dailyBrief: checked(notify)?.daily_brief ?? true,
    };
  });

const shareSchema = z.object({ channelId: uuid, events: z.array(z.enum(SHARE_EVENTS)).max(5), includeDealValue: z.boolean() });
export const saveShareSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof shareSchema>) => shareSchema.parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    return checked(await context.supabase.rpc("connect_command", { _action: "share_set", _data: data }));
  });

export const turnOffSharing = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await limit(context.userId);
    return checked(await context.supabase.rpc("connect_command", { _action: "share_off", _data: {} }));
  });

export const setOrgLinkPreviews = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string; enabled: boolean }) => z.object({ orgId: uuid, enabled: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    return checked(await context.supabase.rpc("connect_command", { _action: "org_settings", _data: { orgId: data.orgId, linkPreviews: data.enabled } }));
  });

export const setDailyBrief = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { enabled: boolean }) => z.object({ enabled: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    return checked(await context.supabase.rpc("connect_command", { _action: "brief", _data: { enabled: data.enabled } }));
  });

/** The author asks for previews after sending; the server re-reads the message through their RLS client. */
export const requestLinkPreviews = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string }) => z.object({ messageId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { previewMessage } = await import("./link-preview.server");
    const result = await previewMessage(context.supabase, context.userId, data.messageId, { admin: supabaseAdmin });
    return { state: result.state, count: result.previews.length };
  });

export const removeLinkPreview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { messageId: string }) => z.object({ messageId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    return checked(await context.supabase.rpc("connect_command", { _action: "remove_preview", _data: { messageId: data.messageId } }));
  });

/** Manual trigger: same once-per-day claim, off switch and Team pause as the scheduled run. */
export const sendBriefNow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid().optional() }).parse(input ?? {}))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const { sendWorkspaceBrief } = await import("./workspace-brief.server");
    // The org is re-checked server-side (non-guest membership) inside sendWorkspaceBrief.
    return sendWorkspaceBrief(context.userId, data.orgId ? { orgId: data.orgId } : {});
  });

export const listMoveTargets = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const rows = checked(await context.supabase.from("members").select("org_id,role,orgs!members_org_id_fkey(name)").eq("user_id", context.userId)) ?? [];
    return rows.filter(r => ["owner", "admin", "manager"].includes(r.role)).map(r => ({ id: r.org_id, name: (r.orgs as { name?: string } | null)?.name ?? "Organization", role: r.role }));
  });

export const moveAgencyWorkspace = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { workspaceId: string; orgId: string }) => z.object({ workspaceId: uuid, orgId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const { requireFeature } = await import("./entitlements.server");
    await requireFeature(context.supabase, context.userId, "agency_workflow");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { moveClientWorkspace } = await import("./agency-move.server");
    return moveClientWorkspace(context.supabase, context.userId, data.workspaceId, data.orgId, supabaseAdmin);
  });

export const getDailyBrief = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const row = checked(await context.supabase.from("notification_settings").select("daily_brief").eq("user_id", context.userId).maybeSingle());
    return { enabled: row?.daily_brief ?? true };
  });
