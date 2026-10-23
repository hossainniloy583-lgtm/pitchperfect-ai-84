import { capsFor, decideAction, fenceUntrusted, type Action, type Level } from "./guardrails";
import { localDate } from "../desk";
async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
export class GuardrailStop extends Error {
  constructor(public state: string, public rule: string) { super(state === "over_budget" ? "Budget reached" : state === "paused" ? "All agents are paused" : state === "waiting_approval" ? "Waiting on you" : `Action blocked: ${rule}`); }
}
export async function agentSettings(userId: string) {
  const sb = await db();
  const { data, error } = await sb.from("desk_settings").select("*").eq("user_id",userId).maybeSingle();
  if (error) throw new GuardrailStop("paused","settings_unavailable");
  const { getEntitlement } = await import("../entitlements.server");
  const ent = await getEntitlement(sb,userId);
  return { paused: data?.agents_paused ?? false, blocked:!!data?.ai_block_code, blockReason:data?.ai_block_reason??null, autonomy: (data?.autonomy ?? {}) as Partial<Record<Action,Level>>, timezone: data?.timezone ?? "UTC", ...capsFor(ent.plan,data?.daily_ai_cap,data?.monthly_ai_cap) };
}
export async function auditAction(userId: string, missionId: string, agent: string, action: Action, decision: string, rule: string, taskId?: string) {
  const sb=await db();
  const {error}=await sb.from("agent_traces").insert({user_id:userId,mission_id:missionId,task_id:taskId??null,agent,tool:action,action_type:action,guard_decision:decision,decision:decision==="allowed"||decision==="approve"?"allowed":"blocked",rule,result:decision==="allowed"||decision==="approve"?"ok":"blocked",started_at:new Date().toISOString()});
  if(error) throw new GuardrailStop("paused","audit_unavailable");
}
export async function enforceAction(userId: string, missionId: string, agent: string, action: Action, opts: { taskId?: string; body?: string; optedOut?: boolean; aiStep?: boolean } = {}) {
  const sb=await db();
  const settings=await agentSettings(userId);
  if(settings.blocked){await auditAction(userId,missionId,agent,action,"blocked","ai_access_paused",opts.taskId);throw new GuardrailStop("paused",settings.blockReason??"ai_access_paused");}
  let approval: Parameters<typeof decideAction>[0]["approval"];
  if(opts.taskId) {
    const {data}=await sb.from("agent_action_approvals").select("*").eq("user_id",userId).eq("mission_id",missionId).eq("task_id",opts.taskId).eq("action_type",action).eq("status","approved").eq("body",opts.body??"").order("version",{ascending:false}).limit(1).maybeSingle();
    if(data) approval={version:data.version,approvedVersion:data.version,exactBody:opts.body??"",approvedBody:data.body};
  }
  const result=decideAction({action,autonomy:settings.autonomy,paused:settings.paused,optedOut:opts.optedOut ?? false,...(approval ? {approval} : {})});
  if(result.decision!=="allowed") {
    await auditAction(userId,missionId,agent,action,result.decision,result.rule,opts.taskId);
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
      await auditAction(userId,missionId,agent,action,state,state==="over_budget"?"account_ai_cap":"global_pause",opts.taskId);
      throw new GuardrailStop(state,"account_ai_cap");
    }
  }
  await auditAction(userId,missionId,agent,action,"allowed",result.rule,opts.taskId);
}
export async function notebookContext(userId: string, agent: string) {
  const sb=await db();
  const {data}=await sb.from("agent_notes").select("body,source,pinned,created_at").eq("user_id",userId).eq("agent_id",agent).order("pinned",{ascending:false}).order("created_at",{ascending:false}).limit(50);
  // Pinned user notes first, then user notes, then learned notes: learning never outranks the user.
  const { orderNotesForPrompt } = await import("./learning");
  return fenceUntrusted({notebook:orderNotesForPrompt(data??[])});
}
export async function prospectOptedOut(userId: string, prospectId: string | null) {
  if(!prospectId) return false;
  const sb=await db();
  const [{data:p,error},{data:f,error:fe}]=await Promise.all([
    sb.from("prospects").select("business_name,website,outcome").eq("id",prospectId).eq("user_id",userId).maybeSingle(),
    sb.from("business_facts").select("label,value").eq("user_id",userId).eq("section","do_not_contact").eq("status","confirmed").is("forgotten_at",null)
  ]);
  if(error||fe||!p) return true;
  const { optedOut }=await import("../desk");
  return optedOut(p,f??[]);
}