import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { completeNextStepRules, nurtureNext, phaseForStatus } from "./pipeline";
import { scopeInput, type Scope } from "./rover-scope";

// Agency A1: optional `scope` on every function; rows are reached only through rover-scope.server.

const uuid = z.string().uuid();

/**
 * One query per table plus in-memory joins (same pattern as exportPipelineCsv).
 * Returns open and closed prospects with deal value, primary contact,
 * last activity, follow-up step and whether an outreach draft exists.
 */
export const listPipeline = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ workspace: uuid.optional(), scope: scopeInput }).parse(i ?? {}))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { userId } = context;
    const db = r.read;
    type T = import("@/integrations/supabase/types").Database["public"]["Tables"];
    let pq = applyScope(db.from("prospects").select("*"), r.scope, userId).order("created_at", { ascending: false });
    if (data.workspace && r.scope.kind === "personal") pq = pq.eq("workspace_id", data.workspace);
    const [p, d, c, a, o] = (await Promise.all([
      pq,
      applyScope(db.from("deals").select("*"), r.scope, userId),
      applyScope(db.from("contacts").select("*"), r.scope, userId).order("is_primary", { ascending: false }),
      applyScope(db.from("prospect_activities").select("*"), r.scope, userId).order("created_at", { ascending: false }),
      applyScope(db.from("outreach_messages").select("prospect_id"), r.scope, userId),
    ])) as unknown as [{ data: T["prospects"]["Row"][] | null; error: unknown }, { data: T["deals"]["Row"][] | null }, { data: T["contacts"]["Row"][] | null }, { data: T["prospect_activities"]["Row"][] | null }, { data: { prospect_id: string }[] | null }];
    if (p.error) throw new Error("Could not load your pipeline.");

    const ids = new Set((p.data ?? []).map((r) => r.id));
    const deal = new Map((d.data ?? []).filter((x) => ids.has(x.prospect_id)).map((x) => [x.prospect_id, x]));
    const contact = new Map<string, (typeof c.data extends (infer T)[] | null ? T : never)>();
    for (const x of c.data ?? []) if (ids.has(x.prospect_id) && !contact.has(x.prospect_id)) contact.set(x.prospect_id, x);
    const drafts = new Set((o.data ?? []).map((x) => x.prospect_id));

    const lastActivity = new Map<string, string>();
    const activities = new Map<string, { kind: string; detail: string | null; created_at: string }[]>();
    for (const x of a.data ?? []) {
      if (!ids.has(x.prospect_id)) continue;
      if (!lastActivity.has(x.prospect_id)) lastActivity.set(x.prospect_id, x.created_at);
      const list = activities.get(x.prospect_id) ?? [];
      if (list.length < 8) list.push({ kind: x.kind, detail: x.detail, created_at: x.created_at });
      activities.set(x.prospect_id, list);
    }

    return (p.data ?? []).map((r) => {
      const ct = contact.get(r.id);
      const dl = deal.get(r.id);
      return {
        ...r,
        deal_value: dl?.value ?? null,
        deal_currency: dl?.currency ?? "USD",
        deal_outcome: dl?.outcome ?? null,
        contact_name: ct?.full_name ?? null,
        contact_title: ct?.title ?? null,
        contact_channel: ct?.email ? "Email" : ct?.phone ? "Phone" : ct?.linkedin_url ? "LinkedIn" : null,
        last_activity_at: lastActivity.get(r.id) ?? null,
        recent_activities: activities.get(r.id) ?? [],
        has_draft: drafts.has(r.id),
      };
    });
  });

/**
 * Tick on a card: logs what the user did and schedules the next reminder.
 * Never sends anything. Step 4 on Contacted returns a prompt so the UI can
 * open the mark-lost dialog (or Nurture, handled by nurtureProspect below).
 */
export const completeNextStep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ prospectId: uuid, scope: scopeInput }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, prospectInScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const { userId } = context;
    const supabase = r.write;
    const prospect = (await prospectInScope(r, data.prospectId, "id,status,next_action,follow_up_step")) as { id: string; status: string; next_action: string | null; follow_up_step: number };

    const result = completeNextStepRules(prospect);
    if (result.kind === "prompt_lost") return { kind: "prompt_lost" as const };
    if (!result.patch || !result.activity) throw new Error('Next step unavailable.');
    if ((result.activity.kind === 'sent' || ['Contacted','Qualified'].includes(prospect.status)) && r.scope.kind === "client") {
      // The Verifier send gate is personal-only until A1b; never skip it, so client accounts can't tick sends yet.
      throw new Error("Marking sends on a client account arrives with the client Verifier. Update the stage instead.");
    }
    if (result.activity.kind === 'sent' || ['Contacted','Qualified'].includes(prospect.status)) {
      const {data:draft}=await supabase.from('outreach_messages').select('id,content,channel').eq('user_id',userId).is("org_id", null).eq('prospect_id',data.prospectId).order('created_at',{ascending:false}).limit(1).maybeSingle();
      if(!draft)throw new Error('No draft to review. Open Outreach drafts first.');
      const c=await import('./verify/verify.server');
      await c.assertSendable(userId,'outreach_message',draft.id,draft.content,()=>c.verifyOutreach(userId,data.prospectId,draft.channel,true));
    }
    await applyStep(supabase, userId, data.prospectId, prospect.status, result.patch, result.activity, r.scope);
    return { kind: "update" as const, toast: result.toast ?? "Done", patch: result.patch };
  });

/** Nurture choice from the mark-lost prompt: schedules a check-in in 30 days. */
export const nurtureProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ prospectId: uuid, scope: scopeInput }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, prospectInScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    await prospectInScope(r, data.prospectId, "id");
    const { userId } = context;
    const result = nurtureNext();
    await applyStep(r.write, userId, data.prospectId, null, result.patch!, result.activity!, r.scope);
    return { kind: "update" as const, toast: result.toast ?? "Check-in scheduled", patch: result.patch };
  });

type Supa = { from: (t: string) => any };

async function applyStep(
  supabase: Supa,
  userId: string,
  prospectId: string,
  previousStatus: string | null,
  patch: { status?: string; next_action: string; next_action_due: string | null; follow_up_step: number },
  activity: { kind: string; detail: string },
  scope: Scope,
) {
  const { applyScope, scopedInsertValues } = await import("./rover-scope.server");
  const owner = scopedInsertValues(scope, userId);
  const update: Record<string, unknown> = { ...patch };
  const stageChanged = patch.status != null && patch.status !== previousStatus;
  if (stageChanged) update["stage_changed_at"] = new Date().toISOString();
  const { error } = await applyScope(supabase.from("prospects").update(update as never).eq("id", prospectId), scope, userId);
  if (error) throw new Error("Could not update this prospect.");
  await supabase.from("prospect_activities").insert({ ...owner, prospect_id: prospectId, kind: activity.kind, detail: activity.detail });
  if (stageChanged) {
    await supabase
      .from("prospect_activities")
      .insert({ ...owner, prospect_id: prospectId, kind: "stage", detail: `Moved to ${patch.status}` });
  }
}

/**
 * Marks a prospect won or lost, recording the outcome on the prospect and its
 * deal. Reopen restores the last open stage remembered in the activity log.
 */
export const closeProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ prospectId: uuid, outcome: z.enum(["won", "lost"]), reason: z.string().trim().max(500).optional(), scope: scopeInput }).parse(i),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, prospectInScope, applyScope, scopedInsertValues } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const { userId } = context;
    const supabase = r.write;
    const owner = scopedInsertValues(r.scope, userId);
    const prospect = (await prospectInScope(r, data.prospectId, "id,status,recommended_service")) as { id: string; status: string };
    if (phaseForStatus(prospect.status)) {
      await supabase.from("prospect_activities").insert({
        ...owner,
        prospect_id: data.prospectId,
        kind: "note",
        detail: `Last open stage: ${prospect.status}`,
      });
    }
    const status = data.outcome === "won" ? "Won" : "Lost";
    const { error } = await applyScope(supabase
      .from("prospects")
      .update({
        status,
        outcome: data.outcome,
        outcome_reason: data.reason || null,
        stage_changed_at: new Date().toISOString(),
        follow_up_step: 0,
      } as never)
      .eq("id", data.prospectId), r.scope, userId);
    if (error) throw new Error("Could not update this prospect.");
    await supabase.from("prospect_activities").insert({
      ...owner,
      prospect_id: data.prospectId,
      kind: "stage",
      detail: `Moved to ${status}`,
    });
    const { data: deal } = await applyScope(r.read.from("deals").select("prospect_id").eq("prospect_id", data.prospectId), r.scope, userId).maybeSingle();
    if (deal) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await applyScope(supabaseAdmin.from("deals").update({ outcome: data.outcome, outcome_reason: data.reason || null }).eq("prospect_id", data.prospectId), r.scope, userId);
    }
    return { ok: true };
  });

/** Reopens a closed prospect back into its last open stage (from the log). */
export const reopenProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ prospectId: uuid, scope: scopeInput }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, prospectInScope, applyScope, scopedInsertValues } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const { userId } = context;
    const supabase = r.write;
    await prospectInScope(r, data.prospectId, "id,status");
    const { data: marker } = await applyScope(r.read
      .from("prospect_activities")
      .select("detail")
      .eq("prospect_id", data.prospectId), r.scope, userId)
      .eq("kind", "note")
      .like("detail", "Last open stage:%")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const last = marker?.detail?.replace("Last open stage: ", "").trim();
    const status = last && phaseForStatus(last) ? last : "New";
    const phase = phaseForStatus(status)!;
    const { error } = await applyScope(supabase
      .from("prospects")
      .update({
        status,
        outcome: null,
        outcome_reason: null,
        stage_changed_at: new Date().toISOString(),
        follow_up_step: 0,
        next_action: phase.defaultNext,
        next_action_due: new Date(Date.now() + phase.defaultDueDays * 86_400_000).toISOString(),
      } as never)
      .eq("id", data.prospectId), r.scope, userId);
    if (error) throw new Error("Could not reopen this prospect.");
    await supabase.from("prospect_activities").insert({
      ...scopedInsertValues(r.scope, userId),
      prospect_id: data.prospectId,
      kind: "stage",
      detail: `Reopened to ${status}`,
    });
    return { ok: true, status };
  });
