import { localDate, safeTimeZone } from "./desk";
import { effectiveLevel, type Action, type Level } from "./agents/guardrails";
import { normalizeTier } from "./plans";
import { normalizeDomain, normalizeName } from "./lead-quality";
export const EVENT_KINDS = ["prospect_analyzed","stage_changed","follow_up_due","reply_logged","signal_detected","deal_going_cold","deal_lost","mission_blocked"] as const;
export type EventKind = typeof EVENT_KINDS[number];
export type Schedule = {freq:"daily"|"weekdays"|"weekly";time:string;weekday?:number};
export const ROUTINE_LIMITS = {Free:0,Starter:2,Pro:10,Agency:30};
export const RECORD_CAP=25;
export function routineLimit(plan:string){return ROUTINE_LIMITS[normalizeTier(plan)];}
export function canActivate(plan:string,otherActive:number){return otherActive<routineLimit(plan);}
function parts(iso:string,tz:string){const p=new Intl.DateTimeFormat("en-CA",{timeZone:safeTimeZone(tz),year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(iso));const g=(t:string)=>Number(p.find(x=>x.type===t)?.value);return {year:g("year"),month:g("month"),day:g("day"),hour:g("hour"),minute:g("minute")};}
export function localInstant(date:string,time:string,tz:string){const [y,m,d]=date.split("-").map(Number),[h,min]=time.split(":").map(Number);let utc=Date.UTC(y??2000,(m??1)-1,d??1,h??0,min??0);const target=utc;for(let i=0;i<4;i++){const p=parts(new Date(utc).toISOString(),tz);const actual=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute);const diff=target-actual;utc+=diff;if(!diff)break;}return new Date(utc).toISOString();}
export function nextRun(schedule:Schedule,tz:string,after:string){const date=localDate(after,tz);for(let i=0;i<9;i++){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+i);const day=d.getUTCDay();if(schedule.freq==="weekdays"&&(day===0||day===6))continue;if(schedule.freq==="weekly"&&day!==(schedule.weekday??1))continue;const candidate=localInstant(d.toISOString().slice(0,10),schedule.time,tz);if(candidate>after)return candidate;}throw new Error("Invalid schedule");}
export function scheduleLabel(s:Schedule){return `${s.freq==="daily"?"Every day":s.freq==="weekdays"?"Every weekday":`Every ${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][s.weekday??1]}`} at ${s.time}`;}
export const EVENT_LABELS:Record<EventKind,string>={prospect_analyzed:"When a prospect is analyzed",stage_changed:"When a stage changes",follow_up_due:"When a follow-up is due",reply_logged:"When a reply is logged",signal_detected:"When a signal is detected",deal_going_cold:"When a deal is going cold",deal_lost:"When a deal is lost",mission_blocked:"When a mission is blocked"};
export function eventAllowed(routineId:string,event:{origin:string;chain_depth:number}){return event.origin!==`routine:${routineId}`&&(event.origin==="user"||event.chain_depth<2);}
export function nextDepth(event:{origin:string;chain_depth:number}){return event.origin==="user"?0:event.chain_depth+1;}
export function cooldownAllows(last:string|null,now:string){return !last||Date.parse(now)-Date.parse(last)>=86400000;}
export function failureState(current:number,failed:boolean,status:string){const failures=failed?current+1:0;return {consecutive_failures:failures,status:status==="tripped"||failures>=3?"tripped":status};}
export function runGate(input:{paused:boolean;blocked?:boolean;status:string;usedToday:number;usedMonth:number;daily:number;monthly:number;runsToday:number;max:number}){if(input.paused||input.blocked)return "paused";if(input.status!=="active")return input.status;if(input.usedToday>=input.daily||input.usedMonth>=input.monthly)return "budget_reached";if(input.runsToday>=input.max)return "daily_limit";return "allowed";}
export function safePayload(payload:Record<string,unknown>){const allowed=["analysis_id","activity_id","signal_id","mission_id","prospect_id","deal_id"];return Object.entries(payload).every(([k,v])=>allowed.includes(k)&&typeof v==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v));}
export function autoPlan(actions:Action[],autonomy:Partial<Record<Action,Level>>){return actions.every(a=>["auto","auto_notify"].includes(effectiveLevel(a,autonomy)));}
export function findDuplicate<T extends {website?:string|null;business_name:string;city?:string|null}>(rows:T[],candidate:T){const domain=normalizeDomain(candidate.website);return (domain?rows.find(p=>normalizeDomain(p.website)===domain):undefined)??rows.find(p=>normalizeName(p.business_name)===normalizeName(candidate.business_name)&&normalizeName(p.city)===normalizeName(candidate.city));}
export function capRecords<T>(rows:T[],alreadyCreated:number){return rows.slice(0,Math.max(0,RECORD_CAP-alreadyCreated));}
export const ROUTINE_TEMPLATES = [
 {name:"Morning follow-ups",agent_id:"manager",instruction:"Build today's due and overdue follow-ups from the supplied pipeline. Draft each follow-up inside Rover for human review. Never send. Cite each prospect record.",trigger_kind:"schedule",schedule:{freq:"daily",time:"08:30"}},
 {name:"Draft due follow-ups",agent_id:"writer",instruction:"Draft the due follow-up for this prospect using verified evidence. Hand it to the Verifier. Never send.",trigger_kind:"event",event_kind:"follow_up_due"},
 {name:"Signal to opener",agent_id:"researcher",instruction:"Explain why the supplied new signal matters and suggest a one-line opener. Store it as a sourced research artifact on the prospect, never send.",trigger_kind:"event",event_kind:"signal_detected"},
 {name:"Weekly new leads",agent_id:"scout",instruction:"Find up to 10 new companies matching the ideal-client facts in the confirmed Business Brain. Use public web research when Apollo is unavailable and say so. Supply source-backed company records only, never invent contacts.",trigger_kind:"schedule",schedule:{freq:"weekly",time:"09:00",weekday:1}},
 {name:"Learn from lost deals",agent_id:"strategist",instruction:"Write one learned notebook note of at most 500 characters about this loss pattern using recorded facts, not guesses. Do not change permissions or budgets.",trigger_kind:"event",event_kind:"deal_lost"}
] as const;