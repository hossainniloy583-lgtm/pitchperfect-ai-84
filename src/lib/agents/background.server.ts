import {withLease,reconcileRuns} from "../routines.server";
import {agentSettings} from "./guardrails.server";
/** Fixed batch, database single flight, no recursive wake-ups. */
export async function runBackground(){return withLease("agent-background",async()=>{const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");const {runTick}=await import("./agents.server");const {data:missions}=await db.from("agent_missions").select("id,user_id").eq("status","running").order("updated_at").limit(5);let ticks=0;for(const m of missions??[]){const s=await agentSettings(m.user_id);if(s.paused||s.blocked)continue;try{const r=await runTick(m.user_id,m.id);ticks++;if(r.state==="completed")await db.from("agent_missions").update({completion_unseen:true}).eq("id",m.id);}catch(e){await db.from("agent_missions").update({status:"needs_input"}).eq("id",m.id);await db.from("agent_messages").insert({user_id:m.user_id,mission_id:m.id,agent:"lead",content:e instanceof Error?e.message.slice(0,500):"Background work stopped. Review this mission.",meta:{kind:"error"}});}}await reconcileRuns();
// Workspace task agents share this cron-secured runner and lease.
let taskAgents={processed:0};try{const {runWorkspaceAgents}=await import("./workspace-agents.server");taskAgents=await runWorkspaceAgents();}catch{console.error("[task-agent] batch unavailable");}
return {ticks,taskAgents};});}
