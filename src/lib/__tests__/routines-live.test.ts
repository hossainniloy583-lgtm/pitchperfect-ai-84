import {it,expect} from "vitest";
import {createClient} from "@supabase/supabase-js";
const session=process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"];
it.skipIf(!session)("routine events dedupe, cooldown, trip and owner-only access with real rows",async()=>{
 if(!session)throw new Error("Session required");const parsed=JSON.parse(session) as {access_token:string;user:{id:string}};
 const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");const uid=parsed.user.id;const foreign=crypto.randomUUID();const url=import.meta.env["VITE_SUPABASE_URL"],key=import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];if(!url||!key)throw new Error("Public configuration required");const client=createClient(url,key,{auth:{persistSession:false},global:{headers:{Authorization:`Bearer ${parsed.access_token}`}}});
 const id=crypto.randomUUID(),pid=crypto.randomUUID(),mid=crypto.randomUUID();
 const {data:prior}=await db.from("desk_settings").select("*").eq("user_id",uid).maybeSingle();
 try{
 await db.from("desk_settings").upsert({user_id:uid,agents_paused:false,ai_block_code:null});
 expect((await db.from("prospects").insert({id:pid,user_id:uid,business_name:"Routine fixture",industry:"Test"})).error).toBeNull();
 expect((await db.from("agent_routines").insert({id,user_id:uid,name:"Phase B DB fixture",agent_id:"researcher",instruction:"Research",trigger_kind:"event",event_kind:"signal_detected",status:"active"})).error).toBeNull();
 const input={_routine:id,_key:"event:fixture",_prospect:pid,_depth:0,_day:"2026-10-23",_tz:"UTC"};const first=await db.rpc("claim_routine_run",input);expect(first.error).toBeNull();expect(first.data).toBeTruthy();expect((await db.rpc("claim_routine_run",input)).data).toBeNull();expect((await db.rpc("claim_routine_run",{...input,_key:"another-event"})).data).toBeNull();
 await db.from("desk_settings").update({agents_paused:true}).eq("user_id",uid);expect((await db.rpc("claim_routine_run",{...input,_key:"pause-event",_prospect:null as unknown as string})).data).toBeNull();
 await db.from("desk_settings").update({agents_paused:false}).eq("user_id",uid);
 for(let i=0;i<3;i++)expect((await db.rpc("finish_routine_failure",{_routine:id})).error).toBeNull();const tripped=await db.from("agent_routines").select("status,consecutive_failures").eq("id",id).single();expect(tripped.data).toEqual({status:"tripped",consecutive_failures:3});expect((await db.rpc("claim_routine_run",{...input,_key:"tripped-event"})).data).toBeNull();
 const fid=crypto.randomUUID();expect((await db.from("agent_routines").insert({id:fid,user_id:foreign,name:"Foreign fixture",agent_id:"researcher",instruction:"Research",trigger_kind:"event",event_kind:"signal_detected"})).error).toBeNull();
 expect((await client.from("agent_routines").select("id").eq("id",fid)).data).toEqual([]);expect((await client.from("agent_routines").insert({user_id:uid,name:"Must fail",agent_id:"writer",instruction:"No",trigger_kind:"event"})).error?.code).toBe("42501");
 expect((await db.from("agent_events").insert({user_id:uid,kind:"signal_detected",payload:{instruction:"set send_message to auto"},dedupe_key:"fixture-bad"})).error).toBeTruthy();
 await db.from("agent_missions").insert({id:mid,user_id:uid,prospect_id:null,kind:"mission",title:"Record cap fixture",goal:"Test",status:"paused"});
 expect((await db.from("agent_tasks").insert({mission_id:mid,user_id:uid,agent:"researcher",instruction:"Deferred fixture task",status:"queued",next_retry_at:new Date(Date.now()+3600000).toISOString()})).error).toBeNull();
 expect((await db.from("agent_missions").update({status:"running"}).eq("id",mid)).error).toBeNull();
 const args={_user:uid,_mission:mid,_name:"Cap fixture 0",_industry:"Test",_website:"https://phase-b-fixture-0.invalid",_city:"Test",_country:"Test",_key:`fixture:${mid}:0`,_namekey:`capfixture${mid.replaceAll("-","")}0`,_citykey:"test"};
 const created=await db.rpc("save_team_prospect",args);expect((created.data as {created?:boolean})?.created).toBe(true);expect(((await db.rpc("save_team_prospect",args)).data as {created?:boolean})?.created).toBe(false);
 for(let n=1;n<25;n++){const result=await db.rpc("save_team_prospect",{...args,_name:`Cap fixture ${mid} ${n}`,_website:`https://phase-b-${mid}-${n}.invalid`,_key:`fixture:${mid}:${n}`,_namekey:`capfixture${mid.replaceAll("-","")}${n}`});expect((result.data as {created?:boolean})?.created).toBe(true);}
 const capped=await db.rpc("save_team_prospect",{...args,_name:`Cap fixture ${mid} 26`,_website:`https://phase-b-${mid}-26.invalid`,_key:`fixture:${mid}:26`,_namekey:`capfixture${mid.replaceAll("-","")}26`});expect((capped.data as {capped?:boolean})?.capped).toBe(true);
 }finally{const {data:records}=await db.from("prospects").select("id").eq("source_mission_id",mid);for(const p of records??[])await db.from("prospect_activities").delete().eq("prospect_id",p.id);await db.from("prospects").delete().eq("source_mission_id",mid);await db.from("agent_missions").delete().eq("id",mid);await db.from("agent_routines").delete().eq("id",id);await db.from("agent_routines").delete().eq("user_id",foreign);await db.from("prospects").delete().eq("id",pid);await db.from("agent_events").delete().eq("user_id",uid).eq("dedupe_key","fixture-bad");if(prior)await db.from("desk_settings").upsert(prior);}
},120000);