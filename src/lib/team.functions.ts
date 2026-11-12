import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { ACTIONS, LEVELS, capsFor, effectiveLevel, type Action, type Level } from "./agents/guardrails";
import { AGENTS } from "./agents/registry";
import { localDate } from "./desk";
const ids=Object.keys(AGENTS) as [string,...string[]];
/** Drop the join columns used only for the account filter. */
function strip<T extends {agent_missions?:unknown}>(rows:T[]|null):Omit<T,"agent_missions">[]{return (rows??[]).map(({agent_missions:_m,...rest})=>rest);}
export const getTeamHQ=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const uid=context.userId;
  // Agency A1b: Team HQ shows the current account's missions (Personal or one client). Children without their own
  // scope columns (approvals, traces) are joined to their mission and filtered by that mission's account.
  const {resolveScope,applyScope}=await import("./rover-scope.server");
  const r=await resolveScope(context,undefined,"read");const sb=context.supabase,scope=r.scope; // read scope: the caller RLS client, typed
  const own=<Q,>(q:Q)=>applyScope(q,scope,uid);
  const byMission=<Q,>(q:Q):Q=>{const x=q as unknown as {eq:(c:string,v:string)=>unknown;is:(c:string,v:null)=>unknown};return (scope.kind==="client"?(x.eq("agent_missions.org_id",scope.orgId) as typeof x).eq("agent_missions.space_id",scope.spaceId):x.is("agent_missions.org_id",null)) as unknown as Q;};
  const {agentSettings}=await import("./agents/guardrails.server");
  const settings=await agentSettings(uid);
  const today=localDate(new Date().toISOString(),settings.timezone);
  const [missions,tasks,artifacts,approvals,traces,notes,steps,credits,customs]=await Promise.all([
    own(sb.from("agent_missions").select("id,prospect_id,title,status,plan,goal,created_at")).not("kind","in","(court,workspace)").is("brief_date",null).order("created_at",{ascending:false}).limit(100),
    own(sb.from("agent_tasks").select("id,mission_id,agent,instruction,status,error")).in("status",["running","queued"]).limit(200),
    own(sb.from("agent_artifacts").select("id,mission_id,agent,title,kind,body,status,verdict,approval_version")).eq("status","pending").order("created_at",{ascending:false}).limit(100),
    // Approvals are decided by the person who staged them, so each user sees their own pending ones in this account.
    byMission(sb.from("agent_action_approvals").select("*, agent_missions!inner(org_id,space_id)").eq("user_id",uid).eq("status","pending")).order("created_at",{ascending:false}).limit(100),
    byMission(sb.from("agent_traces").select("id,mission_id,agent,action_type,tool,decision,guard_decision,rule,result,started_at, agent_missions!inner(org_id,space_id)").eq("user_id",uid).gte("started_at",new Date(Date.now()-48*3600000).toISOString())).order("started_at",{ascending:false}).limit(100),
    context.supabase.from("agent_notes").select("*").eq("user_id",uid).order("pinned",{ascending:false}).order("created_at",{ascending:false}),
    context.supabase.from("agent_step_reservations").select("day").eq("user_id",uid).eq("month",today.slice(0,7)),
    context.supabase.from("usage_ledger").select("quantity").eq("user_id",uid).eq("status","succeeded").gte("settled_at",`${today}T00:00:00Z`),
    context.supabase.from("custom_agents").select("*").eq("user_id",uid).order("created_at")
  ]);
  for(const r of [missions,tasks,artifacts,approvals,traces,notes,steps,credits,customs]) if(r.error) throw new Error("Could not load Team HQ.");
  return {settings:{...settings,learning_off:(await context.supabase.from("desk_settings").select("learning_off").eq("user_id",uid).maybeSingle()).data?.learning_off??[]},missions:missions.data??[],tasks:tasks.data??[],artifacts:artifacts.data??[],approvals:strip(approvals.data),traces:strip(traces.data).filter(t=>localDate(t.started_at,settings.timezone)===today),notes:notes.data??[],customAgents:customs.data??[],usage:{today:(steps.data??[]).filter(x=>x.day===today).length,month:(steps.data??[]).length,credits:(credits.data??[]).reduce((sum,x)=>sum+x.quantity,0)}};
});
export const saveTeamRules=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({paused:z.boolean().optional(),autonomy:z.record(z.enum(ACTIONS),z.enum(LEVELS)).optional(),daily:z.number().int().min(0).optional(),monthly:z.number().int().min(0).optional(),learning_off:z.array(z.string().max(60)).max(50).optional()}).parse(d)).handler(async ({data,context}) => { const shared = await import("./channels/actions.server"); return shared.saveTeamRulesForUser(context,data); });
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
export const decideAgentAction=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(d=>z.object({id:z.string().uuid(),version:z.number().int(),action:z.enum(["approve","reject","edit"]),body:z.string().max(8000).optional(),reason:z.string().max(500).optional()}).parse(d)).handler(async ({data,context}) => { const shared = await import("./channels/actions.server"); return shared.decideAgentActionForUser(context,data); });