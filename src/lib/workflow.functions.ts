import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scopeInput } from "./rover-scope";
import type { Database } from "@/integrations/supabase/types";

type Activity = Database["public"]["Tables"]["prospect_activities"]["Row"];
type Lead = Pick<Database["public"]["Tables"]["leads"]["Row"], "first_name" | "last_name" | "title" | "email" | "email_status" | "linkedin_url" | "source" | "employee_count" | "created_at" | "revealed">;

export const listProspectWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospectId: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ prospectId: z.string().uuid(), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, prospectInScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    await prospectInScope(r, data.prospectId, "id");
    const [activities, lead] = await Promise.all([
      applyScope(r.read.from("prospect_activities").select("*").eq("prospect_id", data.prospectId), r.scope, context.userId).order("created_at", { ascending: false }),
      applyScope(r.read.from("leads").select("first_name,last_name,title,email,email_status,linkedin_url,source,employee_count,created_at,revealed").eq("prospect_id", data.prospectId), r.scope, context.userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (activities.error) throw new Error("Could not load activity.");
    const l = lead.data as Lead | null;
    return { activities: (activities.data ?? []) as Activity[], lead: l ? { ...l, email: l.revealed ? l.email : null } : null };
  });

export const recordProspectActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospectId: string; kind: string; channel?: string; detail?: string; dueAt?: string | null; scope?: { orgId: string; spaceId: string } | null }) => z.object({
    prospectId: z.string().uuid(), kind: z.enum(["sent", "reply", "meeting", "follow_up", "stage"]),
    channel: z.string().max(40).optional(), detail: z.string().max(1000).optional(), dueAt: z.string().datetime().nullable().optional(), scope: scopeInput,
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, prospectInScope, applyScope, scopedInsertValues } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const prospect = (await prospectInScope(r, data.prospectId, "id,status")) as { id: string; status: string };
    let senderIdentityId: string | null = null;
    if (data.kind === "sent") {
      if (!data.channel) throw new Error("Choose a draft channel before marking it sent.");
      const { sendBlocked } = await import("./claim-check");
      const { data: msg } = await applyScope(r.read.from("outreach_messages").select("id,content,verification,sender_identity_id").eq("prospect_id", data.prospectId).eq("channel", data.channel), r.scope, context.userId).maybeSingle();
      if (sendBlocked((msg as { verification?: unknown } | null)?.verification as never)) throw new Error("CLAIMS_UNVERIFIED: This draft contains claims Rover can't back up. Edit the flagged sentences, save, then mark it sent.");
      if (!msg) throw new Error("Draft not found.");
      const m = msg as { id: string; content: string; sender_identity_id: string | null };
      // Suppression is a hard stop before verification, sender checks or any activity write.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { assertProspectNotSuppressed } = await import("./suppression.server");
      await assertProspectNotSuppressed(supabaseAdmin, r.scope, context.userId, data.prospectId);
      // Same hash-bound Court gate in every scope (client drafts use the agency rulebook).
      const vs = await import("./verify/verify.server");
      await vs.assertSendable(context.userId, "outreach_message", m.id, m.content, () => vs.verifyOutreach(context.userId, data.prospectId, data.channel ?? "", true, false, r.scope), r.scope);
      const { assertDraftSendIdentity } = await import("./sender-identities.server");
      await assertDraftSendIdentity(context.supabase, context.userId, r.scope, m.id);
      senderIdentityId = m.sender_identity_id;
    }
    const { error } = await r.write.from("prospect_activities").insert({
      ...scopedInsertValues(r.scope, context.userId), prospect_id: data.prospectId, kind: data.kind,
      channel: data.channel ?? null, detail: data.detail ?? null, due_at: data.dueAt ?? null, sender_identity_id: senderIdentityId,
    });
    if (error) throw new Error("Could not save activity.");
    const status = data.kind === "sent" && ["New", "Reviewed", "Ready to Contact"].includes(prospect.status) ? "Contacted" : data.kind === "reply" ? "Replied" : data.kind === "meeting" ? "Meeting Booked" : null;
    if (status) {
      const { error: statusError } = await applyScope(r.write.from("prospects").update({ status }).eq("id", data.prospectId), r.scope, context.userId);
      if (statusError) throw new Error("Activity saved, but the stage could not be updated.");
    }
    if (data.kind === "meeting" && r.scope.kind === "client") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { queueOrgWebhookEvent } = await import("./org-webhooks.server");
      await queueOrgWebhookEvent(supabaseAdmin, { orgId: r.scope.orgId, spaceId: r.scope.spaceId, targetId: data.prospectId, type: "meeting.booked", counts: { meetings: 1 } }).catch(() => undefined);
    }
    return { ok: true };
  });

export const listActionCenter = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "read");
    const { data, error } = await applyScope(r.read.from("prospect_activities")
      .select("id, prospect_id, kind, due_at, detail, prospects(business_name, status, assignee_id)"), r.scope, context.userId)
      .eq("kind", "follow_up").not("due_at", "is", null)
      .order("due_at", { ascending: true }).limit(100);
    if (error) throw new Error("Could not load follow-ups.");
    return (data ?? []) as never[] as { id: string; prospect_id: string; kind: string; due_at: string | null; detail: string | null; prospects: { business_name: string; status: string; assignee_id: string | null } | null }[];
  });
