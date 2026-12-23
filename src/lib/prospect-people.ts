import { Parser } from "htmlparser2";
import { z } from "zod";
import type { Tier } from "./plans";
import type { ResearchMode, ResearchPage } from "./prospect-research";
import { researchUrlSchema } from "./prospect-research";
export const ROLE_GROUPS = ["decision_maker", "influencer", "user", "other"] as const;
export type RoleGroup = typeof ROLE_GROUPS[number];
export const PEOPLE_COST = 1;
export const peopleAllowed = (plan: Tier) => plan !== "Free";
export const roleSuggestions = (mode: ResearchMode): Record<RoleGroup, string> => mode === "agency_audit"
 ? { decision_maker:"Owner or marketing lead", influencer:"Marketing or website lead", user:"Marketing coordinator", other:"Company contact" }
 : mode === "b2b_account" ? { decision_maker:"Head of the relevant function", influencer:"Operations or technical lead", user:"Relevant team manager", other:"Procurement contact" }
 : { decision_maker:"Owner", influencer:"Business manager", user:"Location manager", other:"Company contact" };
export function groupRole(role: string): {role_group:RoleGroup;seniority:"c_level"|"head"|"manager"|"other"} {
 const seniority = /\b(chief|ceo|cfo|cto|cmo|coo|president|owner|founder)\b/i.test(role) ? "c_level" : /\b(head|director|vp|vice president)\b/i.test(role) ? "head" : /\bmanager\b/i.test(role) ? "manager" : "other";
 const role_group: RoleGroup = seniority === "c_level" || seniority === "head" ? "decision_maker" : /\b(lead|manager|architect|advisor)\b/i.test(role) ? "influencer" : /\b(engineer|analyst|coordinator|specialist|assistant)\b/i.test(role) ? "user" : "other";
 return {role_group,seniority};
}
export const personSchema = z.object({full_name:z.string().trim().min(2).max(200),role_title:z.string().trim().min(2).max(200),source_url:researchUrlSchema,public_email:z.string().email().max(320).nullable().default(null),public_phone:z.string().trim().max(40).nullable().default(null)});
export type PersonEvidence = z.infer<typeof personSchema> & ReturnType<typeof groupRole> & {fetched_at:string;source_date:string|null};
export const normalizedPersonName = (name:string) => name.trim().toLowerCase().replace(/\s+/g," ");
export async function personRemovalKey(name:string) {
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(normalizedPersonName(name)));
 return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
const rolePattern=/\b(chief|ceo|cfo|cto|cmo|coo|owner|founder|president|head|director|manager|lead|engineer|analyst|coordinator|specialist|advisor|architect|assistant)\b/i;
/** Local candidate blocks only; never associate a page-wide mailto with every person. */
export function parsePeople(page: ResearchPage): unknown[] {
 const candidates:unknown[]=[];
 type Block={tag:string;text:string[];emails:string[];phones:string[];heading:boolean};
 const stack:Block[]=[];let skip=0;let json="",jsonScript=false;
 const consumeJson=(raw:string)=>{try{const walk=(value:unknown,depth=0):void=>{if(depth>8||!value||typeof value!=="object")return;if(Array.isArray(value)){value.slice(0,100).forEach(v=>walk(v,depth+1));return;}const obj=value as Record<string,unknown>;if(obj["@type"]==="Person" || Array.isArray(obj["@type"])&&obj["@type"].includes("Person")) candidates.push({full_name:obj["name"],role_title:obj["jobTitle"],source_url:page.url,public_email:typeof obj["email"]==="string"?obj["email"].replace(/^mailto:/i,""):null,public_phone:obj["telephone"]??null});for(const v of Object.values(obj))walk(v,depth+1);};walk(JSON.parse(raw));}catch{/* Untrusted malformed JSON is discarded. */}};
 const parser=new Parser({onopentag(tag,attrs){
  if(tag==="script"){skip++;jsonScript=/ld\+json/i.test(attrs["type"]??"");json="";}else if(["style","noscript"].includes(tag))skip++;
  if(skip)return;
  stack.push({tag,text:[],emails:[],phones:[],heading:/^h[1-6]$/.test(tag)});
  const href=attrs["href"]??"";if(tag==="a"&&/^(mailto|tel):/i.test(href)){let contact="";try{contact=decodeURIComponent(href.replace(/^(mailto|tel):/i,"").split("?")[0]??"");}catch{return;}for(const b of stack){if(/^mailto:/i.test(href))b.emails.push(contact);else b.phones.push(contact);}}
 },ontext(text){if(jsonScript){json+=text;return;}if(!skip)for(const b of stack)b.text.push(text);},onclosetag(tag){
  if(["script","style","noscript"].includes(tag)){if(tag==="script"&&jsonScript)consumeJson(json);jsonScript=false;skip=Math.max(0,skip-1);return;}if(skip)return;
  const at=stack.map(b=>b.tag).lastIndexOf(tag);if(at<0)return;const blocks=stack.splice(at);
  for(const b of blocks){const raw=b.text.join(" ").replace(/\s+/g," ").trim();if(!raw||raw.length>500)continue;
   // A clear name heading followed by a role, or an explicit name – role line.
   const m=raw.match(/^([\p{L}][\p{L}'’.\-]+(?:\s+[\p{L}][\p{L}'’.\-]+){1,3})\s*(?:[–—|:]|\s-\s)\s*(.{2,160})$/u);
   if(m&&rolePattern.test(m[2]??""))candidates.push({full_name:m[1],role_title:m[2],source_url:page.url,public_email:b.emails.length===1?b.emails[0]:null,public_phone:b.phones.length===1?b.phones[0]:null});
  }
 }},{decodeEntities:true});parser.end(page.html);
 // Heading + adjacent role within the same small card, decoded with the HTML parser.
 const cards=page.html.match(/<(?:article|li|div)\b[^>]*>\s*<h[2-6]\b[^>]*>[\s\S]*?<\/(?:article|li|div)>/gi)??[];
 for(const card of cards.slice(0,100)){
  const name=card.match(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]>/i)?.[1];const role=card.match(/<\/(?:h[2-6])>\s*<(?:p|span)\b[^>]*>([\s\S]*?)<\/(?:p|span)>/i)?.[1];
  const plain=(html:string)=>{let s="";new Parser({ontext:t=>{s+=t;}},{decodeEntities:true}).end(html);return s.trim();};
  if(name&&role&&rolePattern.test(plain(role)))candidates.push({full_name:plain(name),role_title:plain(role),source_url:page.url,public_email:card.match(/href=["']mailto:([^"'?]+)["']/i)?.[1]??null,public_phone:card.match(/href=["']tel:([^"'?]+)["']/i)?.[1]??null});
 }
 return candidates;
}
/** Exact, case-sensitive visible name AND role, same fetched source. Contacts must be explicitly present locally. */
export function verifyPeople(raw:unknown[],pages:ResearchPage[]):PersonEvidence[]{
 const found=new Map<string,PersonEvidence>();
 for(const value of raw.slice(0,200)){const result=personSchema.safeParse(value);if(!result.success)continue;const p=result.data,page=pages.find(s=>s.url===p.source_url);if(!page||!page.text.includes(p.full_name)||!page.text.includes(p.role_title))continue;
  const local=parsePeople(page).map(x=>personSchema.safeParse(x)).filter(x=>x.success).map(x=>x.data).find(x=>x.full_name===p.full_name&&x.role_title===p.role_title);
  // AI may identify a name/role, never supply contact details that deterministic evidence does not associate.
  const person={...p,public_email:local?.public_email??null,public_phone:local?.public_phone??null,...groupRole(p.role_title),fetched_at:page.fetched_at,source_date:page.source_date};
  found.set(`${normalizedPersonName(p.full_name)}\n${p.source_url}`,person);
 }
 return [...found.values()];
}
