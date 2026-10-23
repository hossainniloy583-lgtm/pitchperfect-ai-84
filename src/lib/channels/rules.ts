import { safeTimeZone } from "../desk";
export const NOTICE_KINDS = ["daily_brief","waiting","routine_tripped","budget_reached","mission_finished"] as const;
export const RISKY = new Set(["contact_reveal","spend_credits","stage_change"]);
export function privateChat(type: string) { return type === "private"; }
export function validText(text: string) { return text.trim().length > 0 && text.length <= 2000; }
export function usableToken(row: {expires_at:string;consumed_at:string|null}, now=Date.now()) { return !row.consumed_at && Date.parse(row.expires_at)>now; }
export function approvalState(version:number,current:number,action:string,confirmed:boolean) {
  if(version!==current)return "changed";
  return RISKY.has(action)&&!confirmed ? "confirm" : "allowed";
}
export function quietNow(now:Date,timezone:string,hours:{start:string;end:string}) {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:safeTimeZone(timezone),hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
  return hours.start===hours.end ? false : hours.start<hours.end ? parts>=hours.start&&parts<hours.end : parts>=hours.start||parts<hours.end;
}
export function safeTelegramText(text:string) {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,"[contact hidden]")
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g,"[contact hidden]")
    .replace(/https?:\/\/[^\s)]+/g, url=>url.startsWith("https://pitchperfect-ai-84.lovable.app/")?url:"[link in Rover]").slice(0,3200);
}
export function notificationText(kind:string,business="") {
  const labels:Record<string,string>={daily_brief:"Today's brief is ready",waiting:"Needs your decision",routine_tripped:"Routine paused after 3 failures",budget_reached:"Budget reached",mission_finished:"Mission finished"};
  return safeTelegramText(`${business ? business.slice(0,80)+" · " : ""}${labels[kind]??"Rover update"}`);
}