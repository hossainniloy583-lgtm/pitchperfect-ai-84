import { capsFor, decideAction, fenceUntrusted, type Action, type Level } from "./guardrails";
import { localDate } from "../desk";
async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
export class GuardrailStop extends Error {
  constructor(public state: string, public rule: string) { super(state === "over_budget" ? "Budget reached" : state === "paused" ? "All agents are paused" : state === "waiting_approval" ? "Waiting on you" : `Action blocked: ${rule}`); }
}
/** Workspace audit context: ids only, never message bodies. */
export type AuditContext = { orgId?: string; spaceId?: string | null; channelId?: string; messageId?: string; workTaskId?: string; tokensIn?: number; tokensOut?: number };
export async function agentSettings(userId: string) {
  const sb = await db();
  const { data, error } = await sb.from("desk_settings").select("*").eq("user_id",userId).maybeSingle();
  if (error) throw new GuardrailStop("paused","settings_unavailable");
  const { getEntitlement } = await import("../entitlements.server");
  const ent = await getEntitlement(sb,userId);
  return { paused: data?.agents_paused ?? false, blocked:!!data?.ai_block_code, blockReason:data?.ai_block_reason??null, autonomy: (data?.autonomy ?? {}) as Partial<Record<Action,Level>>, timezone: data?.timezone ?? "UTC", ...capsFor(ent.plan,data?.daily_ai_cap,data?.monthly_ai_cap) };
}
export async function auditAction(userId: string, missionId: string, agent: string, action: Action | string, decision: string, rule: string, taskId?: string, context: AuditContext = {}) {
  const sb=await db();
  const {error}=await sb.from("agent_traces").insert({user_id:userId,mission_id:missionId,task_id:taskId??null,agent,tool:action,action_type:action,guard_decision:decision,decision:decision==="allowed"||decision==="approve"?"allowed":"blocked",rule,result:decision==="allowed"||decision==="approve"?"ok":"blocked",started_at:new Date().toISOString(),org_id:context.orgId??null,space_id:context.spaceId??null,channel_id:context.channelId??null,message_id:context.messageId??null,work_task_id:context.workTaskId??null,tokens_in:context.tokensIn??null,tokens_out:context.tokensOut??null});
  if(error) throw new GuardrailStop("paused","audit_unavailable");
}
async function clientGuardrails(userId: string, missionId: string, action: Action, aiStep: boolean, audit: AuditContext) {
  const sb = await db();
  let orgId = audit.orgId ?? null, spaceId = audit.spaceId ?? null;
  if (!orgId || !spaceId) {
    const { data: mission } = await sb.from("agent_missions").select("org_id,space_id").eq("id", missionId).eq("user_id", userId).maybeSingle();
    orgId = orgId ?? mission?.org_id ?? null; spaceId = spaceId ?? mission?.space_id ?? null;
  }
  if (!orgId || !spaceId) return null;
  const { data: settings, error } = await sb.from("client_guardrails").select("autonomy,daily_send_cap,daily_credit_budget,kill_switch").eq("org_id", orgId).eq("space_id", spaceId).maybeSingle();
  if (error) throw new GuardrailStop("paused", "client_guardrails_unavailable");
  const scopedAudit = { ...audit, orgId, spaceId };
  if (!settings) return { settings: null, audit: scopedAudit, usedSends: 0, usedCredits: 0 };
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const [sends, credits] = await Promise.all([
    action === "send_message" && settings.daily_send_cap != null ? sb.from("prospect_activities").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("space_id", spaceId).eq("kind", "sent").gte("created_at", start.toISOString()) : Promise.resolve({ count: 0 }),
    (aiStep || action === "spend_credits") && settings.daily_credit_budget != null ? sb.from("usage_ledger").select("quantity").eq("org_id", orgId).eq("space_id", spaceId).in("status", ["reserved", "settled"]).gte("created_at", start.toISOString()).limit(10000) : Promise.resolve({ data: [] }),
  ]);
  return { settings, audit: scopedAudit, usedSends: sends.count ?? 0, usedCredits: (credits.data ?? []).reduce((sum: number, row: { quantity: number }) => sum + row.quantity, 0) };
}

export async function enforceAction(userId: string, missionId: string, agent: string, action: Action, opts: { taskId?: string; body?: string; optedOut?: boolean; aiStep?: boolean; autonomy?: (user: Partial<Record<Action, Level>>) => Partial<Record<Action, Level>>; audit?: AuditContext } = {}) {
  const sb=await db();
  const settings=await agentSettings(userId);
  const client = await clientGuardrails(userId, missionId, action, opts.aiStep ?? false, opts.audit ?? {});
  const audit=client?.audit??opts.audit??{};
  if(action==="send_message"){
    const {data:mission}=await sb.from("agent_missions").select("prospect_id,org_id,space_id").eq("id",missionId).eq("user_id",userId).maybeSingle();
    if(mission?.prospect_id){try{const {assertProspectNotSuppressed}=await import("../suppression.server");const scope=mission.org_id&&mission.space_id?{kind:"client" as const,orgId:mission.org_id,spaceId:mission.space_id}:{kind:"personal" as const};await assertProspectNotSuppressed(sb,scope,userId,mission.prospect_id);}catch{await auditAction(userId,missionId,agent,action,"blocked","suppressed",opts.taskId,audit);throw new GuardrailStop("blocked_by_lock","suppressed");}}
  }
  if(settings.blocked){await auditAction(userId,missionId,agent,action,"blocked","ai_access_paused",opts.taskId,audit);throw new GuardrailStop("paused",settings.blockReason??"ai_access_paused");}
  let approval: Parameters<typeof decideAction>[0]["approval"];
  if(opts.taskId) {
    const {data}=await sb.from("agent_action_approvals").select("*").eq("user_id",userId).eq("mission_id",missionId).eq("task_id",opts.taskId).eq("action_type",action).eq("status","approved").eq("body",opts.body??"").order("version",{ascending:false}).limit(1).maybeSingle();
    if(data) approval={version:data.version,approvedVersion:data.version,exactBody:opts.body??"",approvedBody:data.body};
  }
  // Context overlays (e.g. workspace defaults) may only add defaults beneath the user's own rules;
  // decideAction still applies hard locks, pause and budgets afterwards.
  const userAutonomy=opts.autonomy?opts.autonomy(settings.autonomy):settings.autonomy;
  const autonomy={...userAutonomy,...((client?.settings?.autonomy??{}) as Partial<Record<Action,Level>>)};
  const result=decideAction({action,autonomy,paused:settings.paused,optedOut:opts.optedOut ?? false,clientKillSwitch:client?.settings?.kill_switch??false,clientUsedSends:client?.usedSends??0,clientSendCap:client?.settings?.daily_send_cap??null,clientUsedCredits:client?.usedCredits??0,clientCreditBudget:client?.settings?.daily_credit_budget??null,...(approval ? {approval} : {})});
  if(result.decision!=="allowed") {
    await auditAction(userId,missionId,agent,action,result.decision,result.rule,opts.taskId,audit);
    if(result.decision==="waiting_approval" && opts.taskId) {
      const {error}=await sb.from("agent_action_approvals").upsert({user_id:userId,mission_id:missionId,task_id:opts.taskId,action_type:action,body:opts.body??"",status:"pending"},{onConflict:"task_id,action_type,version",ignoreDuplicates:true});
      if(error) throw new GuardrailStop("paused","approval_unavailable");
    }
    throw new GuardrailStop(settings.paused?"paused":result.decision,result.rule);
  }
  if(opts.aiStep) {
    const {data,error}=await sb.rpc("reserve_agent_step",{_user:userId,_mission:missionId,_agent:agent,_day:localDate(new Date().toISOString(),settings.timezone),_daily:settings.daily,_monthly:settings.monthly});
    if(error || data!=="allowed") {
      const state=error?"paused":String(data);
      await auditAction(userId,missionId,agent,action,state,state==="over_budget"?"account_ai_cap":"global_pause",opts.taskId,audit);
      throw new GuardrailStop(state,"account_ai_cap");
    }
  }
  await auditAction(userId,missionId,agent,action,"allowed",result.rule,opts.taskId,audit);
}
export async function notebookContext(userId: string, agent: string) {
  const sb=await db();
  const {data}=await sb.from("agent_notes").select("body,source,pinned,created_at").eq("user_id",userId).eq("agent_id",agent).order("pinned",{ascending:false}).order("created_at",{ascending:false}).limit(50);
  // Pinned user notes first, then user notes, then learned notes: learning never outranks the user.
  const { orderNotesForPrompt } = await import("./learning");
  return fenceUntrusted({notebook:orderNotesForPrompt(data??[])});
}
export async function prospectOptedOut(userId: string, prospectId: string | null, scope: import("../rover-scope").Scope = { kind: "personal" }) {
  if(!prospectId) return false;
  const sb=await db();
  const { applyScope } = await import("../rover-scope");
  // Client accounts check the org's do-not-contact facts (org-wide + that client); personal checks the owner's own.
  const facts=sb.from("business_facts").select("label,value").eq("section","do_not_contact").eq("status","confirmed").is("forgotten_at",null);
  const [{data:p,error},{data:f,error:fe}]=await Promise.all([
    applyScope(sb.from("prospects").select("business_name,website,outcome").eq("id",prospectId),scope,userId).maybeSingle(),
    scope.kind==="client"?facts.eq("org_id",scope.orgId).or(`space_id.is.null,space_id.eq.${scope.spaceId}`):facts.eq("user_id",userId).is("org_id",null)
  ]);
  if(error||fe||!p) return true;
  const { optedOut }=await import("../desk");
  return optedOut(p,f??[]);
}
/** One hidden Team mission per user anchors workspace runs to the existing budgets, approvals and traces. */
export async function ensureWorkspaceMission(userId: string) {
  const sb=await db();
  const {data:found}=await sb.from("agent_missions").select("id").eq("user_id",userId).is("org_id", null).eq("kind","workspace").order("created_at").limit(1).maybeSingle();
  if(found) return found.id;
  const {data,error}=await sb.from("agent_missions").insert({user_id:userId,kind:"workspace",title:"Workspace Rover",goal:"Requests from the shared workspace",status:"chat"}).select("id").single();
  if(error||!data) throw new GuardrailStop("paused","mission_unavailable");
  return data.id;
}
