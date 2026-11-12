import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { guestOnly } from "./portal";

export const getPortalAccess = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.from("members").select("org_id,role").eq("user_id", context.userId);
  if (error) throw new Error("Could not check workspace access.");
  return { guest: guestOnly(data ?? []) };
});

export const getPortalHome = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { loadPortalHome } = await import("./portal.server");
  return loadPortalHome(context.supabase, context.userId, getRequestHeader("host"));
});

const share = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid(), kind: z.enum(["leads", "drafts"]), ids: z.array(z.string().uuid()).min(1).max(500), includeContacts: z.boolean().default(false) });
export const sendClientShare = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((i: unknown) => share.parse(i)).handler(async ({ data, context }) => {
  const { resolveScope, applyScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, { orgId: data.orgId, spaceId: data.spaceId }, "edit");
  if (data.kind === "drafts") {
    const { assertSendable, verifyOutput } = await import("./verify/verify.server");
    for (const id of data.ids) {
      const { data: draft } = await applyScope(r.read.from("outreach_messages").select("id,content,channel,prospect_id").eq("id", id), r.scope, context.userId).maybeSingle();
      if (!draft) throw new Error("Draft not in this client.");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { assertProspectNotSuppressed } = await import("./suppression.server");
      await assertProspectNotSuppressed(supabaseAdmin, r.scope, context.userId, draft.prospect_id);
      await assertSendable(context.userId, "outreach_message", id, draft.content, () => verifyOutput({ userId: context.userId, sourceKind: "outreach_message", sourceId: id, prospectId: draft.prospect_id, missionId: null, body: draft.content, kind: draft.channel, scope: r.scope }), r.scope);
    }
  }
  const { data: result, error } = await context.supabase.rpc("client_portal_command", { _action: "share", _data: data });
  if (error) throw new Error(error.message);
  return result;
});

export const decideClientShare = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ itemId: z.string().uuid().optional(), requestId: z.string().uuid().optional(), decision: z.enum(["approved", "rejected"]).default("approved"), comment: z.string().max(2000).default("") }).refine(v => Boolean(v.itemId) !== Boolean(v.requestId), "Choose one item or one request").parse(i))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("client_portal_command", { _action: data.requestId ? "approve_all" : "decide", _data: data });
    if (error) throw new Error(error.message);
    return result;
  });

export const sendPortalChat = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ channelId: z.string().uuid(), body: z.string().trim().min(1).max(8000) }).parse(i))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("chat_command", { _action: "send", _data: data });
    if (error) throw new Error(error.message);
    return result;
  });