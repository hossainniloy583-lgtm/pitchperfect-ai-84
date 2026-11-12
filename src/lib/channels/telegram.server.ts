import { z } from "zod";
import { privateChat, validText, usableToken, approvalState, safeTelegramText, quietNow, notificationText } from "./rules";
import { hash, opaque, signCallback, secureEqual } from "./crypto.server";
import { sendTelegram, telegram, APP_URL } from "./telegram-api.server";
import { createMissionForUser, sendMissionMessageForUser, saveTeamRulesForUser, decideAgentActionForUser, artifactActionForUser } from "./actions.server";
import { localDate } from "../desk";
import { agentSettings } from "../agents/guardrails.server";
import { enforceRateLimit } from "../rate-limit.server";
import { telegramCanApprove } from '../verify/phase3';
import { bodyHash } from '../verify/verify';
async function db(){return (await import("@/integrations/supabase/client.server")).supabaseAdmin;}
type Link={id:string;user_id:string;external_chat_id:string;mission_id:string|null};
const chat=z.object({id:z.number().int().safe(),type:z.string().max(30),username:z.string().max(64).optional()});
export const updateSchema=z.object({update_id:z.number().int().nonnegative().safe(),message:z.object({chat,text:z.string().max(2000).optional()}).optional(),callback_query:z.object({id:z.string().max(128),data:z.string().max(64).optional(),from:z.object({id:z.number().int().safe()}),message:z.object({chat}).optional()}).optional()});
async function callbackButton(link:Link,target:{id:string|null;kind:"action"|"artifact"|"resume";version:number},operation:"approve"|"reject"|"confirm"|"resume",confirmed=false) {
  const sb=await db();
  const row={id:opaque(),user_id:link.user_id,link_id:link.id,target_id:target.id,target_kind:target.kind,version:target.version,operation,confirmed,expires_at:new Date(Date.now()+86400000).toISOString()};
  const {error}=await sb.from("channel_callbacks").insert({...row,signature:signCallback(row)});if(error)throw new Error("Could not create approval.");
  return {text:operation==="confirm"?"Confirm":operation==="resume"?"Confirm resume":operation==="approve"?"Approve":"Reject",callback_data:row.id};
}
async function approvals(link:Link) {
  const sb=await db();const [a,b]=await Promise.all([sb.from("agent_action_approvals").select("id,version,action_type").eq("user_id",link.user_id).eq("status","pending").limit(5),sb.from("agent_artifacts").select("id,approval_version,kind,verdict").eq("user_id",link.user_id).is("org_id", null).eq("status","pending").limit(5)]);
  if(a.error||b.error)throw new Error("Could not load approvals.");
  if(!a.data?.length&&!b.data?.length)await sendTelegram(link.external_chat_id,"No decisions waiting.");
  for(const row of a.data??[]){
    // External sends stay forbidden, even a human cannot authorize agent sending through Telegram.
    if(["send_message","external_post","delete_data"].includes(row.action_type))continue;
    const target={id:row.id,kind:"action" as const,version:row.version};
    await sendApproval(link,target,row.action_type);
  }
  for(const row of b.data??[]){await sendApproval(link,{id:row.id,kind:'artifact',version:row.approval_version},row.kind);}
}
async function approvalCourt(userId:string,id:string,kind:'action'|'artifact') {
  const sb=await db();
  const {data:v}=await sb.from('verifications').select('id,source_kind,body_hash,verdict,status,ai_checked,verification_findings(severity,resolved)').eq('user_id',userId).is("org_id", null).eq('source_id',id).order('version',{ascending:false}).limit(1).maybeSingle();
  if(!v)return {v:null,criticals:0,warnings:0,allowed:false};
  const {loadSource}=await import('../verify/verify.server');
  const src=await loadSource(sb,userId,v.source_kind as import('../verify/verify').SourceKind,id);
  const open=(v.verification_findings??[]).filter(f=>f.resolved==='open');
  const criticals=open.filter(f=>f.severity==='critical').length,warnings=open.filter(f=>f.severity==='warning').length;
  const expected=kind==='action'?v.source_kind==='action_approval':v.source_kind!=='action_approval';
  const allowed=expected&&src?.status==='pending'&&v.status==='pending'&&v.body_hash===await bodyHash(src.body.slice(0,8000))&&telegramCanApprove({...v,criticals});
  return {v,criticals,warnings,allowed};
}
async function sendApproval(link:Link,target:{id:string;kind:'action'|'artifact';version:number},label:string) {
  const c=await approvalCourt(link.user_id,target.id,target.kind);
  const open={text:'Open in Rover',url:c.v?`${APP_URL}/verifier?case=${c.v.id}`:`${APP_URL}/verifier`};
  const buttons=c.allowed?[[await callbackButton(link,target,'approve'),await callbackButton(link,target,'reject')],[open]]:[[open]];
  await sendTelegram(link.external_chat_id,`${label.replaceAll('_',' ')} · version ${target.version}\n${c.v?.verdict.replaceAll('_',' ')??'Not checked'} · ${c.criticals} critical · ${c.warnings} warning`,{inline_keyboard:buttons});
}
async function handleCallback(link:Link,id:string) {
  const sb=await db();const {data:token,error}=await sb.from("channel_callbacks").select("*").eq("id",id).eq("user_id",link.user_id).eq("link_id",link.id).maybeSingle();
  if(error||!token||!usableToken(token)||!secureEqual(token.signature,signCallback(token)))return "This button expired or was already used. Open in Rover.";
  const {data:active}=await sb.from("channel_links").select("id").eq("id",link.id).is("revoked_at",null).maybeSingle();if(!active)return "Telegram disconnected.";
  const context={supabase:sb,userId:link.user_id};
  if(token.target_kind==="resume") {await saveTeamRulesForUser(context,{paused:false});return "Agents resumed.";}
  const table=token.target_kind==="action"?"agent_action_approvals":"agent_artifacts";
  const {data:row}=await sb.from(table).select("*").eq("id",token.target_id??"").eq("user_id",link.user_id).maybeSingle();
  if(!row||row.status!=="pending")return "This item is no longer waiting.";
  const version="version" in row ? row.version : row.approval_version;
  const action="action_type" in row ? row.action_type : "draft_create";
  if(["send_message","external_post","delete_data"].includes(action))return "This action is not available in Telegram.";
  const state=approvalState(token.version,version,action,token.confirmed);
  if(state==="changed")return "This draft changed. Review the new version";
  if(token.operation!=='reject'&&!(await approvalCourt(link.user_id,row.id,token.target_kind as 'action'|'artifact')).allowed)return 'This case needs review. Open in Rover.';
  if(state==="confirm"&&token.operation!=="reject"){
    // Mark THIS token confirmed atomically, then re-issue the same button; the token is consumed only on the confirming tap.
    const {data:marked}=await sb.from("channel_callbacks").update({confirmed:true}).eq("id",id).eq("confirmed",false).is("consumed_at",null).select("id");
    if(!marked?.length)return "This button was already used.";
    await sendTelegram(link.external_chat_id,`Confirm ${action.replaceAll("_"," ")} for this exact version?`,{inline_keyboard:[[{text:"Confirm",callback_data:token.id}]]});return "Second confirmation required.";
  }
  const {data:used,error:claimError}=await sb.from("channel_callbacks").update({consumed_at:new Date().toISOString()}).eq("id",id).is("consumed_at",null).gt("expires_at",new Date().toISOString()).select("id");
  if(claimError||!used?.length)return "This button was already used.";
  const settings=await agentSettings(link.user_id);if(settings.paused&&token.operation!=="reject")return "All agents are paused. Resume in Rover first.";
  const op=token.operation==="reject"?"reject":"approve";
  if(token.target_kind==="action")await decideAgentActionForUser(context,{id:row.id,version:token.version,action:op});
  else await artifactActionForUser(context,{id:row.id,version:token.version,action:op});
  return op==="approve"?"Approved in Rover. Nothing was sent to a prospect.":"Rejected.";
}
export async function processTelegramUpdate(input:unknown) {
  const update=updateSchema.parse(input),sb=await db();
  const {error:duplicate}=await sb.from("telegram_updates").insert({update_id:update.update_id});
  if(duplicate?.code==="23505")return {duplicate:true};if(duplicate)throw new Error("Update storage unavailable.");
  const incoming=update.message?.chat??update.callback_query?.message?.chat;
  if(!incoming||!privateChat(incoming.type))return {ignored:true};
  const chatId=String(incoming.id),text=update.message?.text??"";
  // Private callback sender must be the linked private-chat identity too.
  if(update.callback_query&&String(update.callback_query.from.id)!==chatId)return {ignored:true};
  await enforceRateLimit(hash(chatId),"telegram_chat","Telegram message limit reached.",true);
  if(text.startsWith("/start ")){
    const code=text.slice(7).trim();
    if(code.startsWith("org_")){
      const {orgTelegramCode}=await import("../org-telegram");if(!orgTelegramCode(code))return {ignored:true};
      const {data:link,error}=await sb.rpc("redeem_org_telegram_link",{_hash:hash(code),_chat:chatId,_username:incoming.username??""});
      if(error)throw new Error("Could not connect organization Telegram.");
      await sendTelegram(chatId,link?"Organization alerts connected to Rover. Alerts contain no message bodies or contact details.":"This organization link expired or was already used. Connect again in Rover.");return {linked:!!link,organization:true};
    }
    if(!/^[A-Za-z0-9_-]{32}$/.test(code))return {ignored:true};
    const {data:link,error}=await sb.rpc("redeem_telegram_link",{_hash:hash(code),_chat:chatId,_username:incoming.username??""});
    if(error)throw new Error("Could not connect Telegram.");
    await sendTelegram(chatId,link?"Telegram connected to Rover. /help for commands.":"This link expired or was already used. Connect again in Rover.");return {linked:!!link};
  }
  const {data:link,error:linkError}=await sb.from("channel_links").select("id,user_id,external_chat_id,mission_id").eq("external_chat_id",chatId).is("revoked_at",null).maybeSingle();
  if(linkError)throw new Error("Channel lookup unavailable.");
  if(!link){const {error}=await sb.from("telegram_unknown_chats").insert({chat_hash:hash(chatId)});if(!error)await sendTelegram(chatId,"This chat isn't linked to a Rover account",{inline_keyboard:[]});else if(error.code!=="23505")throw new Error("Channel lookup unavailable.");return {unlinked:true};}
  await sb.from("channel_links").update({last_seen_at:new Date().toISOString()}).eq("id",link.id).is("revoked_at",null);
  if(update.callback_query){const result=await handleCallback(link,update.callback_query.data??"");await telegram("answerCallbackQuery",{callback_query_id:update.callback_query.id,text:result.slice(0,200),show_alert:true});return {callback:true};}
  if(!validText(text))return {ignored:true};
  const context={supabase:sb,userId:link.user_id},command=text.split(/\s/)[0]?.split("@")[0];
  if(command==="/disconnect"){await sb.from("channel_links").update({revoked_at:new Date().toISOString()}).eq("id",link.id);await sendTelegram(chatId,"Telegram disconnected.",{inline_keyboard:[]});return {ok:true};}
  if(command==="/pause"){await saveTeamRulesForUser(context,{paused:true});await sendTelegram(chatId,"All agents paused.");return {ok:true};}
  if(command==="/resume"){await sendTelegram(chatId,"Resume all agents?",{inline_keyboard:[[await callbackButton(link,{id:null,kind:"resume",version:1},"resume")]]});return {ok:true};}
  if(command==="/help"){await sendTelegram(chatId,"/brief · Today's brief\n/today · Due follow-ups\n/approvals · Waiting on you\n/pause · Pause all agents\n/resume · Confirm resume\n/disconnect · Disconnect\nNothing is sent to prospects from Telegram.");return {ok:true};}
  if(command==="/approvals"){await approvals(link);return {ok:true};}
  if(command==="/brief"){const settings=await agentSettings(link.user_id);const {data:b}=await sb.from("daily_briefs").select("items").eq("user_id",link.user_id).eq("brief_date",localDate(new Date().toISOString(),settings.timezone)).maybeSingle();const {courtDocketForUser}=await import('../verify/phase3.server');const n=(await courtDocketForUser(link.user_id)).filter(v=>v.status==='pending'&&['revision_required','insufficient_evidence'].includes(v.verdict)).length;await sendTelegram(chatId,safeTelegramText(`${(b?.items as {summary?:string}|null)?.summary??"Today's brief is not ready yet."}\n${n} drafts need fixes in Verifier Court\n${APP_URL}/verifier`));return {ok:true};}
  if(command==="/today"){const {briefContext}=await import("../routines.server");const c=await briefContext(link.user_id);await sendTelegram(chatId,c.due.length?c.due.map(p=>`${p.name} · Due follow-up\n${APP_URL}/prospects/${p.id}`).join("\n\n"):"No due follow-ups.");return {ok:true};}
  const settings=await agentSettings(link.user_id);if(settings.paused||settings.blocked){await sendTelegram(chatId,"All agents are paused. Open Rover to review.");return {ok:true};}
  let missionId=link.mission_id;
  if(!missionId){const m=await createMissionForUser(context,{prospectId:null,goal:text.slice(0,1500),kind:"chat"});missionId=m.id;await sb.from("channel_links").update({mission_id:missionId}).eq("id",link.id).is("revoked_at",null);}
  else await sendMissionMessageForUser(context,{id:missionId,text});
  // Same planner/chat path as the web app; only safe output is transported.
  await sb.from("agent_traces").insert({user_id:link.user_id,mission_id:missionId,agent:"lead",tool:"channel:telegram",action_type:"research",decision:"allowed",rule:"linked_private_chat",result:"ok"});
  const {data:reply}=await sb.from("agent_messages").select("content,meta").eq("mission_id",missionId).eq("user_id",link.user_id).is("org_id", null).eq("agent","lead").order("created_at",{ascending:false}).limit(1).maybeSingle();
  const errorReply=(reply?.meta as {kind?:string}|null)?.kind==="error";
  await sendTelegram(chatId,errorReply?"Rover could not complete that request. Open Rover to review.":reply?.content??"Your request is saved in Rover.");return {ok:true};
}
export async function deliverTelegramNotifications() {
  if(!process.env["TELEGRAM_BOT_TOKEN"])return {inactive:true};
  const sb=await db();const {data:rows,error}=await sb.from("channel_notifications").select("*").is("delivered_at",null).order("created_at").limit(30);if(error)throw new Error("Notification queue unavailable.");let delivered=0;const deadline=Date.now()+40000;
  for(const row of rows??[]){if(Date.now()>=deadline)break;if(row.claim_until&&Date.parse(row.claim_until)>Date.now())continue;
    const {data:link}=await sb.from("channel_links").select("*").eq("id",row.link_id).eq("user_id",row.user_id).is("revoked_at",null).maybeSingle();
    if(!link){await sb.from("channel_notifications").update({delivered_at:new Date().toISOString()}).eq("id",row.id);continue;}
    const settings=await agentSettings(row.user_id);
    if(link.muted||!(link.notifications as Record<string,boolean>)[row.kind]){await sb.from("channel_notifications").update({delivered_at:new Date().toISOString()}).eq("id",row.id);continue;}
    if(settings.paused||quietNow(new Date(),settings.timezone,link.quiet_hours as {start:string;end:string}))continue;
    if(row.kind==="daily_brief") {const {data:b}=await sb.from("daily_briefs").select("items").eq("user_id",row.user_id).eq("brief_date",localDate(new Date().toISOString(),settings.timezone)).maybeSingle();if(!(b?.items as {manager?:boolean}|null)?.manager)continue;}
    const {data:claimed}=await sb.from("channel_notifications").update({claim_until:new Date(Date.now()+60000).toISOString()}).eq("id",row.id).is("delivered_at",null).or(`claim_until.is.null,claim_until.lt.${new Date().toISOString()}`).select("id");if(!claimed?.length)continue;
    try {
      let business="",destination=`${APP_URL}/team`;
      if(row.target_id){
        let missionId:string|null=null;
        if(row.kind==="mission_finished"||row.kind==="budget_reached")missionId=row.target_id;
        else if(row.kind==="waiting"){
          const [artifact,action,mission]=await Promise.all([sb.from("agent_artifacts").select("mission_id").eq("id",row.target_id).eq("user_id",row.user_id).is("org_id", null).maybeSingle(),sb.from("agent_action_approvals").select("mission_id").eq("id",row.target_id).eq("user_id",row.user_id).maybeSingle(),sb.from("agent_missions").select("id").eq("id",row.target_id).eq("user_id",row.user_id).is("org_id", null).maybeSingle()]);
          missionId=artifact.data?.mission_id??action.data?.mission_id??mission.data?.id??null;
        }
        if(missionId){
          const {data:m}=await sb.from("agent_missions").select("prospect_id").eq("id",missionId).eq("user_id",row.user_id).is("org_id", null).maybeSingle();
          destination=`${APP_URL}/team?mission=${missionId}`;
          if(m?.prospect_id){const {data:p}=await sb.from("prospects").select("business_name").eq("id",m.prospect_id).eq("user_id",row.user_id).is("org_id", null).maybeSingle();business=p?.business_name??"";destination=`${APP_URL}/prospects/${m.prospect_id}/agents/${missionId}`;}
        }
      }
      let courtLine='';
      if(row.kind==='waiting'&&row.target_id){const {data:v}=await sb.from('verifications').select('id,verdict,verification_findings(severity,resolved)').eq('user_id',row.user_id).is("org_id", null).eq('source_id',row.target_id).order('version',{ascending:false}).limit(1).maybeSingle();const open=(v?.verification_findings??[]).filter(f=>f.resolved==='open');courtLine=`\n${v?.verdict.replaceAll('_',' ')??'Not checked'} · ${open.filter(f=>f.severity==='critical').length} critical · ${open.filter(f=>f.severity==='warning').length} warning`;destination=v?`${APP_URL}/verifier?case=${v.id}`:`${APP_URL}/verifier`;}
      if(row.kind==='daily_brief'){const {courtDocketForUser}=await import('../verify/phase3.server');const n=(await courtDocketForUser(row.user_id)).filter(v=>v.status==='pending'&&['revision_required','insufficient_evidence'].includes(v.verdict)).length;courtLine=`\n${n} drafts need fixes in Verifier Court\n${APP_URL}/verifier`;}
      await sendTelegram(link.external_chat_id,notificationText(row.kind,business)+courtLine,{inline_keyboard:[[{text:"Open in Rover",url:destination}]]});
      await sb.from("channel_notifications").update({delivered_at:new Date().toISOString()}).eq("id",row.id);delivered++;
    }catch{ /* Retry later without logging bodies or credentials. */ }
  }return {delivered};
}