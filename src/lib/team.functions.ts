import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { ACTIONS, LEVELS, capsFor, effectiveLevel, type Action, type Level } from "./agents/guardrails";
import { AGENTS } from "./agents/registry";
import { localDate } from "./desk";
const ids=Object.keys(AGENTS) as [string,...string[]];
export const getTeamHQ=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const sb=context.supabase, uid=context.userId;
  const {agentSettings}=await import("./agents/guardrails.server");
  const settings=await agentSettings(uid);
  const today=localDate(new Date().toISOString(),settings.timezone);
  const [missions,tasks,artifacts,approvals,traces,notes,steps,credits,customs]=await Promise.all([
    sb.from("agent_missions").select("id,prospect_id,title,status,plan,goal,created_at").eq("user_id",uid).is("brief_date",null).order("created_at",{ascending:false}).limit(100),
    sb.from("agent_tasks").select("id,mission_id,agent,instruction,status,error").eq("user_id",uid).in("status",["running","queued"]).limit(200),
    sb.from("agent_artifacts").select("id,mission_id,agent,title,kind,body,status,verdict,approval_version").eq("user_id",uid).eq("status","pending").order("created_at",{ascending:false}).limit(100),
    sb.from("agent_action_approvals").select("*").eq("user_id",uid).eq("status","pending").order("created_at",{ascending:false}).limit(100),
    sb.from("agent_traces").select("id,mission_id,agent,action_type,tool,decision,guard_decision,rule,result,started_at").eq("user_id",uid).gte("started_at",new Date(Date.now()-48*3600000).toISOString()).order("started_at",{ascending:false}).limit(100),
    sb.from("agent_notes").select("*").eq("user_id",uid).order("pinned",{ascending:false}).order("created_at",{ascending:false}),
    sb.from("agent_step_reservations").select("day").eq("user_id",uid).eq("month",today.slice(0,7)),
    sb.from("usage_ledger").select("quantity").eq("user_id",uid).eq("status","succeeded").gte("settled_at",`${today}T00:00:00Z`),
    sb.from("custom_agents").select("*").eq("user_id",uid).order("created_at")
  ]);
  for(const r of [missions,tasks,artifacts,approvals,traces,notes,steps,credits,customs]) if(r.error) throw new Error("Could not load Team HQ.");
  return {settings:{...settings,learning_off:(await sb.from("desk_settings").select("learning_off").eq("user_id",uid).maybeSingle()).data?.learning_off??[]},missions:missions.data??[],tasks:tasks.data??[],artifacts:artifacts.data??[],approvals:approvals.data??[],traces:(traces.data??[]).filter(t=>localDate(t.started_at,settings.timezone)===today),notes:notes.data??[],customAgents:customs.data??[],usage:{today:(steps.data??[]).filter(x=>x.day===today).length,month:(steps.data??[]).length,credits:(credits.data??[]).reduce((sum,x)=>sum+x.quantity,0)}};
});
export const saveTeamRules=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({paused:z.boolean().optional(),autonomy:z.record(z.enum(ACTIONS),z.enum(LEVELS)).optional(),daily:z.number().int().min(0).optional(),monthly:z.number().int().min(0).optional(),learning_off:z.array(z.string().max(60)).max(50).optional()}).parse(d)).handler(async({data,context})=>{
  const {enforceRateLimit}=await import("./rate-limit.server"); await enforceRateLimit(context.userId,"write");
  const {getEntitlement}=await import("./entitlements.server");const ent=await getEntitlement(context.supabase,context.userId);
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
});
export const saveAgentNote=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({id:z.string().uuid().optional(),agent_id:z.enum(ids),body:z.string().trim().min(1).max(500),pinned:z.boolean()}).parse(d)).handler(async({data,context})=>{
  const {enforceRateLimit}=await import("./rate-limit.server");await enforceRateLimit(context.userId,"write");
  if(data.id){const {data:own}=await context.supabase.from("agent_notes").select("id").eq("id",data.id).eq("user_id",context.userId).maybeSingle();if(!own)throw new Error("Note not found.");}
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const row={user_id:context.userId,agent_id:data.agent_id,body:data.body,pinned:data.pinned};
  const r=data.id?await db.from("agent_notes").update(row).eq("id",data.id).eq("user_id",context.userId):await db.from("agent_notes").insert(row);
  if(r.error)throw new Error("Could not save note. If all 50 notes are pinned, unpin one first.");return {ok:true};
});
export const deleteAgentNote=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({id:z.string().uuid()}).parse(d)).handler(async({data,context})=>{
  const {enforceRateLimit}=await import("./rate-limit.server");await enforceRateLimit(context.userId,"write");
  const {data:own}=await context.supabase.from("agent_notes").select("id").eq("id",data.id).eq("user_id",context.userId).maybeSingle();if(!own)throw new Error("Note not found.");
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");const {error}=await db.from("agent_notes").delete().eq("id",data.id).eq("user_id",context.userId);if(error)throw new Error("Could not delete note.");return {ok:true};
});
export const decideAgentAction=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({id:z.string().uuid(),version:z.number().int(),action:z.enum(["approve","reject","edit"]),body:z.string().max(8000).optional(),reason:z.string().max(500).optional()}).parse(d)).handler(async({data,context})=>{
  const {enforceRateLimit}=await import("./rate-limit.server");await enforceRateLimit(context.userId,"write");
  const {data:a}=await context.supabase.from("agent_action_approvals").select("*").eq("id",data.id).eq("user_id",context.userId).maybeSingle();if(!a||a.status!=="pending"||a.version!==data.version)throw new Error("Approval changed. Refresh and review the current version.");
  const {data:missionRow}=await context.supabase.from("agent_missions").select("prospect_id").eq("id",a.mission_id).eq("user_id",context.userId).maybeSingle();
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  if(data.action==="edit"){
    if(!data.body?.trim())throw new Error("Instruction cannot be empty.");
    const {error}=await db.from("agent_action_approvals").update({body:data.body,version:a.version+1,status:"pending"}).eq("id",a.id).eq("version",a.version);if(error)throw new Error("Could not edit approval.");
    if(a.task_id) {
      const {data:task}=await db.from("agent_tasks").select("pending_output").eq("id",a.task_id).eq("user_id",context.userId).maybeSingle();
      const output=task?.pending_output as {artifact?:{body:string};note?:string;records?:unknown[]}|null;
      if(output && a.action_type==="draft_create" && output.artifact) {const before=output.artifact.body;output.artifact.body=data.body;await db.from("agent_tasks").update({pending_output:output as never}).eq("id",a.task_id).eq("user_id",context.userId);const {recordDraftEdit}=await import("./agents/learning.server");const {data:taskRow}=await db.from("agent_tasks").select("agent").eq("id",a.task_id).maybeSingle();await recordDraftEdit(context.userId,a.mission_id,taskRow?.agent??"writer",null,before,data.body,missionRow?.prospect_id??null);}
      else if(output && a.action_type==="record_create") {let records:unknown;try{records=JSON.parse(data.body);}catch{throw new Error("Record approval must contain valid company data.");}if(!Array.isArray(records)||records.length>25)throw new Error("Review at most 25 records.");output.records=records;await db.from("agent_tasks").update({pending_output:output as never}).eq("id",a.task_id).eq("user_id",context.userId);}
      else if(output && a.action_type==="note_write") {output.note=data.body.slice(0,500);await db.from("agent_tasks").update({pending_output:output as never}).eq("id",a.task_id).eq("user_id",context.userId);}
      else await db.from("agent_tasks").update({instruction:data.body.slice(0,1500)}).eq("id",a.task_id).eq("user_id",context.userId);
    }
  }else{
    const {data:changed,error}=await db.from("agent_action_approvals").update({status:data.action==="approve"?"approved":"rejected"}).eq("id",a.id).eq("version",a.version).eq("status","pending").select("id");if(error||!changed?.length)throw new Error("Approval changed.");
    if(data.action==="reject"&&a.task_id){await db.from("agent_tasks").update({status:"skipped"}).eq("id",a.task_id).eq("user_id",context.userId);if(data.reason?.trim()){const {learnFromRejection}=await import("./agents/learning.server");const {data:taskRow}=await db.from("agent_tasks").select("agent").eq("id",a.task_id).maybeSingle();await learnFromRejection(context.userId,a.mission_id,taskRow?.agent??"writer",data.reason,null,missionRow?.prospect_id??null);}}
    await db.from("agent_missions").update({status:"running"}).eq("id",a.mission_id).eq("user_id",context.userId).eq("status","waiting_approval");
  }
  const {auditAction}=await import("./agents/guardrails.server");await auditAction(context.userId,a.mission_id,"user",a.action_type as Action,data.action,`human_${data.action}:version_${a.version}`,a.task_id??undefined);
  return {ok:true};
});