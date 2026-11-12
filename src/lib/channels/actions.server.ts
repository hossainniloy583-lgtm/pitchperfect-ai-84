import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isApprovalCurrent } from "../agents/claim";
import { ACTIONS, LEVELS, capsFor, effectiveLevel, type Action, type Level } from "../agents/guardrails";
type ActionContext = {supabase: SupabaseClient<Database>; userId: string};
/** Web calls carry the current account; Telegram has none, so it always resolves to Personal. */
async function account(context: ActionContext, action: "read" | "create" | "edit" = "read") {
 const { resolveScope } = await import("../rover-scope.server");
 return resolveScope(context, undefined, action);
}
async function ownMission(context: ActionContext, id: string, action: "read" | "create" | "edit" = "read") {
 const r=await account(context, action);
 const { applyScope }=await import("../rover-scope.server");
 const {data,error}=await applyScope(r.read.from("agent_missions").select("*").eq("id",id),r.scope,context.userId).maybeSingle();
 if(error||!data)throw new Error("Mission not found."); return {m:data as Database["public"]["Tables"]["agent_missions"]["Row"],r};
}
export async function createMissionForUser(context: ActionContext, data: any) {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("../rate-limit.server");
    await enforceRateLimit(userId, data.kind === "chat" ? "agent_chat" : "agent_mission");
    const r = await account(context, "create");
    const { prospectInScope, scopedInsertValues } = await import("../rover-scope.server");
    const cols = scopedInsertValues(r.scope, userId);
    if (data.prospectId) await prospectInScope(r, data.prospectId, "id");
    if (data.kind === "mission") {
      const { getEntitlement } = await import("../entitlements.server");
      const { hasFeature } = await import("../plans");
      const ent = await getEntitlement(supabase, userId);
      if (!hasFeature(ent.plan, "full_report")) throw new Error("Rover Team missions are available on Starter and above. Ask Rover is free on every plan.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.playbookId) {
      const { data: pb } = await supabase.from("agent_playbooks").select("id").eq("id", data.playbookId).eq("user_id", userId).eq("archived", false).maybeSingle();
      if (!pb) throw new Error("Playbook not found.");
    }
    const { data: m, error } = await supabaseAdmin
      .from("agent_missions")
      .insert({ ...cols, prospect_id: data.prospectId, kind: data.kind, goal: data.goal, title: data.goal.slice(0, 80), status: data.kind === "chat" ? "chat" : "planning", playbook_id: data.playbookId ?? null })
      .select("id")
      .single();
    if (error || !m) throw new Error("Could not start this mission.");
    const agents = await import("../agents/agents.server");
    try {
      if (data.kind === "chat") await agents.handleUserMessage(userId, m.id, data.goal, r.scope);
      else {
        await supabaseAdmin.from("agent_messages").insert({ ...cols, mission_id: m.id, agent: "user", content: data.goal });
        await agents.planMission(userId, m.id, data.prospectId, data.goal, r.scope);
      }
    } catch (err) {
      const {recordAIBlock}=await import("../agents/ai-block.server");await recordAIBlock(userId,err);
      const msg = err instanceof Error ? err.message : "Planning failed.";
      await supabaseAdmin.from("agent_messages").insert({ ...cols, mission_id: m.id, agent: "lead", content: `I couldn't plan this yet: ${msg}`, meta: { kind: "error" } });
      const state=(err as {state?:string})?.state;
      if (data.kind === "mission") await supabaseAdmin.from("agent_missions").update({ status: state === "over_budget" ? "budget_reached" : state === "paused" ? "paused" : "failed" }).eq("id", m.id);
    }
    return { id: m.id };
  }

export async function sendMissionMessageForUser(context: ActionContext, data: any) {
    const { r } = await ownMission(context, data.id, "edit");
    const { enforceRateLimit } = await import("../rate-limit.server");
    await enforceRateLimit(context.userId, "agent_chat");
    const { handleUserMessage } = await import("../agents/agents.server");
    const { scopedInsertValues } = await import("../rover-scope.server");
    try {
      await handleUserMessage(context.userId, data.id, data.text, r.scope);
    } catch (err) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const {recordAIBlock}=await import("../agents/ai-block.server");await recordAIBlock(context.userId,err);
      await supabaseAdmin.from("agent_messages").insert({ ...scopedInsertValues(r.scope, context.userId), mission_id: data.id, agent: "lead", content: `I couldn't respond: ${err instanceof Error ? err.message : "the AI service is unavailable."}`, meta: { kind: "error" } });
    }
    return { ok: true };
  }

export async function artifactActionForUser(context: ActionContext, data: any) {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("../rate-limit.server");
    await enforceRateLimit(userId, data.action === "reveal" ? "lead_reveal" : "write");
    const r = await account(context, "edit");
    const { applyScope, scopedInsertValues, chargeUsage } = await import("../rover-scope.server");
    const cols = scopedInsertValues(r.scope, userId);
    const { data: art } = await applyScope(r.read.from("agent_artifacts").select("*").eq("id", data.id), r.scope, userId).maybeSingle();
    if (!art) throw new Error("Output not found.");
    const { m } = await ownMission(context, art.mission_id, "edit");
    const w = r.write;
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const d = (art.data ?? {}) as { channel?: string | null; contact?: Record<string, string | null> | null };
    const lead = (content: string) => db.from("agent_messages").insert({ ...cols, mission_id: m.id, agent: "lead", content });

    if (data.action === "edit") {
      if (!data.body?.trim()) throw new Error("Draft cannot be empty.");
      // Learning: store the before/after so the authoring agent can learn the user's style.
      const { recordDraftEdit } = await import("../agents/learning.server");
      await recordDraftEdit(userId, m.id, art.agent, art.id, art.body, data.body.trim(), m.prospect_id);
      // Any edit bumps the version, so an approval made against older content is rejected.
      await db.from("agent_artifacts").update({ body: data.body.trim(), approval_version: art.approval_version + 1, ...(art.status === "approved" ? { status: "pending" } : {}) }).eq("id", art.id);
      if (art.verdict === "REVISION REQUIRED") {
        // A blocked draft stays blocked until the Verifier re-checks the edited text.
        const { data: last } = await db.from("agent_tasks").select("position").eq("mission_id", m.id).order("position", { ascending: false }).limit(1);
        await db.from("agent_tasks").insert({ ...cols, mission_id: m.id, agent: "verifier", instruction: `User edited "${art.title}". Re-check it.`, position: (last?.[0]?.position ?? 0) + 1 });
        await db.from("agent_missions").update({ status: "running" }).eq("id", m.id);
        await lead(`You edited "${art.title}". Asking the Verifier to re-check it before it can be approved.`);
      }
      return { ok: true };
    }
    if (data.action === "reject") {
      await db.from("agent_artifacts").update({ status: "rejected" }).eq("id", art.id).eq("status", "pending");
      // Learning: a rejection reason feeds the authoring agent's notebook.
      if (data.note?.trim()) {
        const { learnFromRejection } = await import("../agents/learning.server");
        await learnFromRejection(userId, m.id, art.agent, data.note, art.id, m.prospect_id);
      }
      return { ok: true };
    }
    if (data.action === "revise") {
      const { data: last } = await db.from("agent_tasks").select("position").eq("mission_id", m.id).order("position", { ascending: false }).limit(1);
      const pos = (last?.[0]?.position ?? 0) + 1;
      await db.from("agent_tasks").insert([
        { ...cols, mission_id: m.id, agent: art.agent, instruction: `User asked to revise "${art.title}". ${data.note ?? ""}`.trim(), position: pos },
        { ...cols, mission_id: m.id, agent: "verifier", instruction: "Re-check the revised output.", position: pos + 1 },
      ]);
      await db.from("agent_missions").update({ status: "running" }).eq("id", m.id);
      await lead(`Sending "${art.title}" back to the team for a revision.`);
      return { ok: true };
    }
    if (!m.prospect_id && ["mark_sent","reveal"].includes(data.action)) throw new Error("Open a prospect mission for this action.");
    if (["approve","mark_sent","reveal"].includes(data.action)) {
      if (!isApprovalCurrent(art.approval_version,data.version)) throw new Error("Review the latest output version first.");
      const { prospectOptedOut }=await import("../agents/guardrails.server");
      if (["outreach","follow_up"].includes(art.kind) && m.prospect_id) {
        const { assertNotSuppressed, assertProspectNotSuppressed } = await import("../suppression.server");
        await assertProspectNotSuppressed(db, r.scope, userId, m.prospect_id);
        if (d.contact?.["email"]) await assertNotSuppressed(db, r.scope, userId, { email: d.contact["email"] });
      }
      if (["outreach","follow_up"].includes(art.kind) && await prospectOptedOut(userId,m.prospect_id,r.scope)) throw new Error("This prospect is opted out or do-not-contact.");
    }
    if (["approve","mark_sent"].includes(data.action) && art.status === "pending" || data.action === "mark_sent") {
      const vs = await import("../verify/verify.server");
      await vs.assertSendable(userId, null, art.id, art.body, () => vs.verifyArtifact(userId, art.id, false, false, r.scope), r.scope);
    }
    if (data.action === "mark_sent") {
      const { canApprove: gateSend } = await import("../agents/policy");
      if (!gateSend(art.verdict).allowed) throw new Error(gateSend(art.verdict).rule);
      if (!m.prospect_id) throw new Error("Prospect required.");
      await w.from("prospect_activities").insert({ ...cols, prospect_id: m.prospect_id, kind: "sent", channel: d.channel ?? "email", detail: `Sent: ${art.title}` });
      const { data: p } = await applyScope(r.read.from("prospects").select("status").eq("id", m.prospect_id), r.scope, userId).maybeSingle();
      if (p && ["New", "Reviewed", "Ready to Contact"].includes(p.status)) await applyScope(w.from("prospects").update({ status: "Contacted" }).eq("id", m.prospect_id), r.scope, userId);
      await db.from("agent_artifacts").update({ status: "sent" }).eq("id", art.id);
      return { ok: true };
    }
    if (data.action === "reveal") {
      if (art.kind !== "contact" || !m.prospect_id) throw new Error("Only prospect contacts can be revealed.");
      const prospectId=m.prospect_id;
      const { UsageError } = await import("../usage.server");
      try {
      return await chargeUsage(r.scope, userId, "lead_reveal", `agent_reveal:${art.id}`, art.id, async () => {
      const { data: p } = await applyScope(r.read.from("prospects").select("business_name,website").eq("id", prospectId), r.scope, userId).maybeSingle();
      const name = (d.contact?.["name"] ?? "").split(" ");
      const { webRevealLead } = await import("../leads.server");
      const found = await webRevealLead({ company_name: p?.business_name ?? null, company_website: p?.website ?? null, company_domain: null, first_name: name[0] ?? null, last_name: name.slice(1).join(" ") || null }).catch(() => null);
      const email = found?.email ?? null;
      if (!email) {
        await lead("No publicly listed email could be found for this contact, so no contact credit was used.");
        return { charge: false, value: { ok: true, found: false } };
      }
      const generic = /^(info|hello|contact|admin|office|enquiries|support|sales|team)@/i.test(email);
      await db.from("agent_artifacts").update({ data: { ...d, contact: { ...(d.contact ?? {}), email, email_type: generic ? "generic" : "probable" } } as never }).eq("id", art.id);
      await db.from("agent_usage_events").insert({ user_id: userId, mission_id: m.id, agent: "scout", kind: "contact_credit" }); // usage is the acting user's
      await lead(`Found a publicly listed ${generic ? "generic company" : "business"} email. 1 contact credit used.${generic ? " This is a shared inbox, not a verified direct contact." : " It's listed publicly but not independently verified."}`);
      return { charge: true, value: { ok: true, found: true } };
      });
      } catch (e) {
        if (e instanceof UsageError) throw new Error(e.code === "over_limit" ? "You've used all contact credits for this period." : e.code === "already_charged" ? "This contact was already looked up." : "This contact lookup is already in progress.");
        throw e;
      }
    }

    // approve — conditional update makes double clicks idempotent
    const { canApprove } = await import("../agents/policy");
    const gate = canApprove(art.verdict);
    if (!gate.allowed) throw new Error(gate.rule);
    if (!isApprovalCurrent(art.approval_version, data.version)) throw new Error("This draft changed since you opened it. Review the latest version, then approve.");
    const { data: claimed } = await db.from("agent_artifacts").update({ status: "approved" }).eq("id", art.id).eq("status", "pending").eq("approval_version", art.approval_version).select("id");
    if (!claimed?.length) return { ok: true };
    if (!m.prospect_id) return { ok: true };
    const body = art.body.slice(0, 3900);
    if (art.kind === "outreach" || art.kind === "follow_up") {
      const { getEntitlement } = await import("../entitlements.server");
      const { channelAllowed } = await import("../plans");
      const ent = await getEntitlement(supabase, userId);
      const channel = art.kind === "follow_up" ? "follow_up" : d.channel || "email";
      if (!channelAllowed(ent.plan, channel)) throw new Error("This channel needs the Starter plan. The draft stays in Mission Outputs.");
      await w.from("outreach_messages").upsert({ ...cols, prospect_id: m.prospect_id, channel, content: art.body, tone: null }, { onConflict: "prospect_id,channel" });
    } else {
      const label = art.kind === "contact" ? "Contact" : art.kind === "opportunity" ? "Opportunity analysis" : "Research";
      const contact = d.contact ? `\n${Object.entries(d.contact).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n")}` : "";
      await w.from("prospect_notes").insert({ ...cols, prospect_id: m.prospect_id, content: `[Rover Team · ${label}] ${art.title}${contact}\n\n${body}`.slice(0, 4000) });
      if (art.kind === "opportunity") {
        const score = Number(/Score:\s*(\d{1,3})/i.exec(art.body)?.[1]);
        if (Number.isFinite(score) && score >= 0 && score <= 100) {
          await applyScope(w.from("prospects").update({ opportunity_score: score, priority: score >= 80 ? "High" : score >= 60 ? "Medium" : "Low" }).eq("id", m.prospect_id), r.scope, userId);
        }
      }
    }
    await w.from("prospect_activities").insert({ ...cols, prospect_id: m.prospect_id, kind: "note", detail: `Approved Rover Team output: ${art.title}` });
    return { ok: true };
  }

export async function saveTeamRulesForUser(context: ActionContext, data: any) {
  const {enforceRateLimit}=await import("../rate-limit.server"); await enforceRateLimit(context.userId,"write");
  const {getEntitlement}=await import("../entitlements.server");const ent=await getEntitlement(context.supabase,context.userId);
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const patch: {agents_paused?:boolean;autonomy?:Record<string,Level>;daily_ai_cap?:number;monthly_ai_cap?:number;learning_off?:string[]}={};
  if(data.paused!==undefined) patch.agents_paused=data.paused;
  if(data.learning_off!==undefined) patch.learning_off=data.learning_off;
  if(data.autonomy) patch.autonomy=Object.fromEntries(ACTIONS.map(a=>[a,effectiveLevel(a,data.autonomy as Partial<Record<Action,Level>>)]));
  const caps=capsFor(ent.plan,data.daily,data.monthly);
  if(data.daily!==undefined)patch.daily_ai_cap=caps.daily;
  if(data.monthly!==undefined)patch.monthly_ai_cap=caps.monthly;
  const {error}=await db.from("desk_settings").upsert({user_id:context.userId,...patch,updated_at:new Date().toISOString()});
  if(error)throw new Error("Could not save team rules.");
  if(data.paused===false) await db.rpc("wake_agent_runner");
  return {ok:true};
}

export async function decideAgentActionForUser(context: ActionContext, data: any) {
  const {enforceRateLimit}=await import("../rate-limit.server");await enforceRateLimit(context.userId,"write");
  // Approvals belong to the mission's creator; client-account staff may decide them once the mission is in their scope.
  const {data:a}=await context.supabase.from("agent_action_approvals").select("*").eq("id",data.id).maybeSingle();if(!a||a.status!=="pending"||a.version!==data.version)throw new Error("Approval changed. Refresh and review the current version.");
  const {m:missionRow,r}=await ownMission(context,a.mission_id,"edit").catch(()=>{throw new Error("Approval changed. Refresh and review the current version.");});
  if(r.scope.kind==="personal"&&a.user_id!==context.userId)throw new Error("Approval changed. Refresh and review the current version.");
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  if(data.action==="edit"){
    if(!data.body?.trim())throw new Error("Instruction cannot be empty.");
    const {error}=await db.from("agent_action_approvals").update({body:data.body,version:a.version+1,status:"pending"}).eq("id",a.id).eq("version",a.version);if(error)throw new Error("Could not edit approval.");
    if(a.task_id) {
      const {data:task}=await db.from("agent_tasks").select("pending_output").eq("id",a.task_id).eq("mission_id",a.mission_id).maybeSingle();
      const output=task?.pending_output as {artifact?:{body:string};note?:string;records?:unknown[]}|null;
      if(output && a.action_type==="draft_create" && output.artifact) {const before=output.artifact.body;output.artifact.body=data.body;await db.from("agent_tasks").update({pending_output:output as never}).eq("id",a.task_id).eq("mission_id",a.mission_id);const {recordDraftEdit}=await import("../agents/learning.server");const {data:taskRow}=await db.from("agent_tasks").select("agent").eq("id",a.task_id).maybeSingle();await recordDraftEdit(context.userId,a.mission_id,taskRow?.agent??"writer",null,before,data.body,missionRow?.prospect_id??null);}
      else if(output && a.action_type==="record_create") {let records:unknown;try{records=JSON.parse(data.body);}catch{throw new Error("Record approval must contain valid company data.");}if(!Array.isArray(records)||records.length>25)throw new Error("Review at most 25 records.");output.records=records;await db.from("agent_tasks").update({pending_output:output as never}).eq("id",a.task_id).eq("mission_id",a.mission_id);}
      else if(output && a.action_type==="note_write") {output.note=data.body.slice(0,500);await db.from("agent_tasks").update({pending_output:output as never}).eq("id",a.task_id).eq("mission_id",a.mission_id);}
      else await db.from("agent_tasks").update({instruction:data.body.slice(0,1500)}).eq("id",a.task_id).eq("mission_id",a.mission_id);
    }
  }else{
    if(data.action==="approve"&&a.action_type==="send_message"&&missionRow.prospect_id){const {assertProspectNotSuppressed}=await import("../suppression.server");await assertProspectNotSuppressed(db,r.scope,context.userId,missionRow.prospect_id);}
    const {data:changed,error}=await db.from("agent_action_approvals").update({status:data.action==="approve"?"approved":"rejected"}).eq("id",a.id).eq("version",a.version).eq("status","pending").select("id");if(error||!changed?.length)throw new Error("Approval changed.");
    if(data.action==="reject"&&a.task_id){await db.from("agent_tasks").update({status:"skipped"}).eq("id",a.task_id).eq("mission_id",a.mission_id);if(data.reason?.trim()){const {learnFromRejection}=await import("../agents/learning.server");const {data:taskRow}=await db.from("agent_tasks").select("agent").eq("id",a.task_id).maybeSingle();await learnFromRejection(context.userId,a.mission_id,taskRow?.agent??"writer",data.reason,null,missionRow?.prospect_id??null);}}
    await db.from("agent_missions").update({status:"running"}).eq("id",a.mission_id).eq("status","waiting_approval");
  }
  const {auditAction}=await import("../agents/guardrails.server");await auditAction(context.userId,a.mission_id,"user",a.action_type as Action,data.action,`human_${data.action}:version_${a.version}`,a.task_id??undefined);
  return {ok:true};
}
