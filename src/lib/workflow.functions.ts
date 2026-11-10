import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listProspectWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospectId: string }) => z.object({ prospectId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: prospect } = await context.supabase.from("prospects").select("id").eq("id", data.prospectId).eq("user_id", context.userId).is("org_id", null).maybeSingle();
    if (!prospect) throw new Error("Prospect not found.");
    const [activities, lead] = await Promise.all([
      context.supabase.from("prospect_activities").select("*").eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).order("created_at", { ascending: false }),
       context.supabase.from("leads").select("first_name,last_name,title,email,email_status,linkedin_url,source,employee_count,created_at,revealed").eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (activities.error) throw new Error("Could not load activity.");
    return { activities: activities.data ?? [], lead: lead.data ? { ...lead.data, email: lead.data.revealed ? lead.data.email : null } : null };
  });

export const recordProspectActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospectId: string; kind: string; channel?: string; detail?: string; dueAt?: string | null }) => z.object({
    prospectId: z.string().uuid(), kind: z.enum(["sent", "reply", "meeting", "follow_up", "stage"]),
    channel: z.string().max(40).optional(), detail: z.string().max(1000).optional(), dueAt: z.string().datetime().nullable().optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { data: prospect } = await context.supabase.from("prospects").select("id,status").eq("id", data.prospectId).eq("user_id", context.userId).is("org_id", null).maybeSingle();
    if (!prospect) throw new Error("Prospect not found.");
    if (data.kind === "sent") {
      if(!data.channel)throw new Error('Choose a draft channel before marking it sent.');
      const { sendBlocked } = await import("./claim-check");
      const { data: msg } = await context.supabase.from("outreach_messages").select("id,content,verification").eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).eq("channel", data.channel).maybeSingle();
      if (sendBlocked(msg?.verification as never)) throw new Error("CLAIMS_UNVERIFIED: This draft contains claims Rover can't back up. Edit the flagged sentences, save, then mark it sent.");
      if (!msg) throw new Error('Draft not found.');
      if (msg) {
        const vs = await import("./verify/verify.server");
        await vs.assertSendable(context.userId, "outreach_message", msg.id, msg.content, () => vs.verifyOutreach(context.userId, data.prospectId, data.channel ?? '', true));
      }
    }
    const { error } = await context.supabase.from("prospect_activities").insert({
      user_id: context.userId, prospect_id: data.prospectId, kind: data.kind,
      channel: data.channel ?? null, detail: data.detail ?? null, due_at: data.dueAt ?? null,
    });
    if (error) throw new Error("Could not save activity.");
    const status = data.kind === "sent" && ["New", "Reviewed", "Ready to Contact"].includes(prospect.status) ? "Contacted" : data.kind === "reply" ? "Replied" : data.kind === "meeting" ? "Meeting Booked" : null;
    if (status) {
      const { error: statusError } = await context.supabase.from("prospects").update({ status }).eq("id", data.prospectId).eq("user_id", context.userId).is("org_id", null);
      if (statusError) throw new Error("Activity saved, but the stage could not be updated.");
    }
    return { ok: true };
  });

export const listActionCenter = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from("prospect_activities")
      .select("id, prospect_id, kind, due_at, detail, prospects(business_name, status)")
      .eq("user_id", context.userId).is("org_id", null).eq("kind", "follow_up").not("due_at", "is", null)
      .order("due_at", { ascending: true }).limit(100);
    if (error) throw new Error("Could not load follow-ups.");
    return data ?? [];
  });
