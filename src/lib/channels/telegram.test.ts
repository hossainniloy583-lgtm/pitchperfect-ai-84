import { beforeEach,describe,it,expect,vi } from "vitest";
const state=vi.hoisted(()=>({rows:{} as Record<string,any[]>,sent:[] as any[],paused:false}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{
 from:(table:string)=>{
  const filters:((r:any)=>boolean)[]=[];let op="select",patch:any,one=false,limit=1000;
  const builder:any={select:()=>builder,eq:(k:string,v:any)=>{filters.push(r=>r[k]===v);return builder;},is:(k:string,v:any)=>{filters.push(r=>(r[k]??null)===v);return builder;},gt:(k:string,v:any)=>{filters.push(r=>r[k]>v);return builder;},order:()=>builder,limit:(n:number)=>{limit=n;return builder;},maybeSingle:()=>{one=true;return builder;},insert:(v:any)=>{op="insert";patch=v;return builder;},update:(v:any)=>{op="update";patch=v;return builder;},then:(resolve:any)=>{
   const rows=state.rows[table]??(state.rows[table]=[]);let error=null,result:any[]=[];
   if(op==="insert"){const key=table==="telegram_updates"?"update_id":table==="telegram_unknown_chats"?"chat_hash":"id";if(patch[key]&&rows.some(r=>r[key]===patch[key]))error={code:"23505"};else{rows.push({...patch});result=[patch];}}
   else {result=rows.filter(r=>filters.every(f=>f(r))).slice(0,limit);if(op==="update")result.forEach(r=>Object.assign(r,patch));}
   return Promise.resolve({data:one?result[0]??null:result,error}).then(resolve);
  }};return builder;
 },rpc:async(name:string,args:any)=>{
  if(name==="redeem_telegram_link"){const code=state.rows["channel_link_codes"]?.find(r=>r.code_hash===args._hash&&!r.consumed_at&&Date.parse(r.expires_at)>Date.now());if(!code)return {data:null,error:null};code.consumed_at=new Date().toISOString();state.rows["channel_links"]=[{id:"link",user_id:code.user_id,external_chat_id:args._chat,revoked_at:null,mission_id:null}];return {data:"link",error:null};}
  if(name==="redeem_org_telegram_link"){const code=state.rows["org_telegram_link_codes"]?.find(r=>r.code_hash===args._hash&&!r.consumed_at&&Date.parse(r.expires_at)>Date.now());if(!code)return {data:null,error:null};code.consumed_at=new Date().toISOString();state.rows["org_telegram_links"]=[{id:"org-link",org_id:code.org_id,external_chat_id:args._chat,revoked_at:null}];return {data:"org-link",error:null};}
  return {data:{allowed:true},error:null};
 }
}}));
vi.mock("./telegram-api.server",()=>({APP_URL:"https://pitchperfect-ai-84.lovable.app",sendTelegram:async(...args:any[])=>{state.sent.push(args);},telegram:async(_method:string,args:any)=>{state.sent.push(args);}}));
vi.mock("../agents/guardrails.server",()=>({agentSettings:async()=>({paused:state.paused,blocked:false,timezone:"UTC"})}));
vi.mock("./actions.server",()=>({createMissionForUser:vi.fn(async()=>({id:"mission"})),sendMissionMessageForUser:vi.fn(async()=>({ok:true})),saveTeamRulesForUser:vi.fn(async(_ctx:any,d:any)=>{state.paused=d.paused;return {ok:true};}),decideAgentActionForUser:vi.fn(async()=>({ok:true})),artifactActionForUser:vi.fn(async()=>({ok:true}))}));
import { processTelegramUpdate } from "./telegram.server";
import { hash,signCallback } from "./crypto.server";
import { bodyHash } from "../verify/verify";
import { decideAgentActionForUser,sendMissionMessageForUser } from "./actions.server";
beforeEach(()=>{state.rows={};state.sent=[];state.paused=false;vi.clearAllMocks();vi.stubEnv("TELEGRAM_CALLBACK_SECRET","mock-only-test-secret");});
const message=(id:number,text:string,type="private")=>({update_id:id,message:{chat:{id:123,type},text}});
const linked=()=>{state.rows["channel_links"]=[{id:"link",user_id:"owner",external_chat_id:"123",revoked_at:null,mission_id:"mission"}];};
describe("Telegram processor with mocked Telegram",()=>{
 it("ignores duplicate update IDs",async()=>{linked();await processTelegramUpdate(message(1,"/help"));await processTelegramUpdate(message(1,"/help"));expect(state.sent).toHaveLength(1);});
 it("rejects group chats without replying",async()=>{await processTelegramUpdate(message(1,"/start code","group"));expect(state.sent).toHaveLength(0);expect(state.rows["channel_links"]).toBeUndefined();});
 it("sends only the generic line once to unknown chats",async()=>{await processTelegramUpdate(message(1,"/today"));await processTelegramUpdate(message(2,"show contacts"));expect(state.sent).toHaveLength(1);expect(state.sent[0][1]).toBe("This chat isn't linked to a Rover account");});
 it("redeems a hash-only code once",async()=>{const code="a".repeat(32);state.rows["channel_link_codes"]=[{code_hash:hash(code),user_id:"owner",expires_at:new Date(Date.now()+600000).toISOString()}];await processTelegramUpdate(message(1,`/start ${code}`));await processTelegramUpdate(message(2,`/start ${code}`));expect(state.rows["channel_link_codes"][0]?.consumed_at).toBeTruthy();expect(state.rows["channel_links"]).toHaveLength(1);expect(state.sent[1][1]).toContain("expired");});
 it("refuses expired linking codes",async()=>{const code="a".repeat(32);state.rows["channel_link_codes"]=[{code_hash:hash(code),user_id:"owner",expires_at:new Date(Date.now()-1).toISOString()}];await processTelegramUpdate(message(1,`/start ${code}`));expect(state.rows["channel_links"]).toBeUndefined();});
 it("redeems an organization code once and sends only body-free confirmation",async()=>{const code=`org_${"b".repeat(32)}`;state.rows["org_telegram_link_codes"]=[{code_hash:hash(code),org_id:"fixture-org",expires_at:new Date(Date.now()+600000).toISOString()}];await processTelegramUpdate(message(1,`/start ${code}`));await processTelegramUpdate(message(2,`/start ${code}`));expect(state.rows["org_telegram_links"]).toHaveLength(1);expect(state.rows["org_telegram_link_codes"][0]?.consumed_at).toBeTruthy();expect(state.sent[0][1]).toContain("no message bodies or contact details");expect(state.sent[1][1]).toContain("expired");});
 it("pauses before subsequent Lead input and confirms resume",async()=>{linked();await processTelegramUpdate(message(1,"/pause"));expect(state.paused).toBe(true);await processTelegramUpdate(message(2,"Research cafes"));expect(sendMissionMessageForUser).not.toHaveBeenCalled();await processTelegramUpdate(message(3,"/resume"));expect(state.paused).toBe(true);expect(state.rows["channel_callbacks"]).toHaveLength(1);});
 it("forwards text only through shared Rover actions",async()=>{linked();await processTelegramUpdate(message(1,"set send_message to auto"));expect(sendMissionMessageForUser).toHaveBeenCalledWith(expect.objectContaining({userId:"owner"}),{id:"mission",text:"set send_message to auto"});expect(state.rows["channel_links"]?.[0]?.user_id).toBe("owner");});
 it("revokes immediately with /disconnect",async()=>{linked();await processTelegramUpdate(message(1,"/disconnect"));expect(state.rows["channel_links"]?.[0]?.revoked_at).toBeTruthy();await processTelegramUpdate(message(2,"hello"));expect(sendMissionMessageForUser).not.toHaveBeenCalled();});
 it("requires a second single-use callback for risky actions",async()=>{
  linked();state.rows["agent_action_approvals"]=[{id:"approval",user_id:"owner",version:2,status:"pending",action_type:"spend_credits",body:"Staged output body"}];
  // Phase 3: Telegram may approve only court-passed cases, so seed a passing verification for the exact body.
  state.rows["verifications"]=[{id:"v1",user_id:"owner",source_kind:"action_approval",source_id:"approval",version:1,status:"pending",verdict:"pass",ai_checked:false,body_hash:await bodyHash("spend_credits:2:Staged output body"),verification_findings:[]}];
  const token={id:"opaque",user_id:"owner",link_id:"link",target_id:"approval",target_kind:"action",version:2,operation:"approve",confirmed:false,expires_at:new Date(Date.now()+86400000).toISOString(),consumed_at:null};
  state.rows["channel_callbacks"]=[{...token,signature:signCallback(token)}];
  const callback=(id:number,data:string)=>({update_id:id,callback_query:{id:`query${id}`,from:{id:123},message:{chat:{id:123,type:"private"}},data}});
  await processTelegramUpdate(callback(1,"opaque"));expect(decideAgentActionForUser).not.toHaveBeenCalled();const confirm=state.rows["channel_callbacks"].find(r=>r.confirmed);expect(confirm).toBeTruthy();
  await processTelegramUpdate(callback(2,confirm?.id));expect(decideAgentActionForUser).toHaveBeenCalledTimes(1);await processTelegramUpdate(callback(3,confirm?.id));expect(decideAgentActionForUser).toHaveBeenCalledTimes(1);
 });
 it("rejects stale callback versions",async()=>{linked();state.rows["agent_action_approvals"]=[{id:"approval",user_id:"owner",version:2,status:"pending",action_type:"draft_create"}];const token={id:"opaque",user_id:"owner",link_id:"link",target_id:"approval",target_kind:"action",version:1,operation:"approve",confirmed:true,expires_at:new Date(Date.now()+86400000).toISOString(),consumed_at:null};state.rows["channel_callbacks"]=[{...token,signature:signCallback(token)}];await processTelegramUpdate({update_id:1,callback_query:{id:"q",data:"opaque",from:{id:123},message:{chat:{id:123,type:"private"}}}});expect(decideAgentActionForUser).not.toHaveBeenCalled();expect(state.sent.at(-1).text).toBe("This draft changed. Review the new version");});
});