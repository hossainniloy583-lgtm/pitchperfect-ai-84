import type { ScopeInput } from "./rover-scope";
import { parsePeople,verifyPeople,peopleAllowed,PEOPLE_COST,roleSuggestions,type PersonEvidence } from "./prospect-people";
import { INTERNAL_PAGE_LIMITS,type ResearchPage,type ResearchMode } from "./prospect-research";
import { crawlResearch,type CrawlDependencies } from "./prospect-research-crawl.server";
export type PeopleInput={prospect_id:string;request_id:string;scope?:ScopeInput};
export type PeopleDeps=CrawlDependencies&{generate?:(pages:ResearchPage[])=>Promise<unknown[]>;charge?:typeof import("./rover-scope.server").chargeUsage;capacity?:typeof import("./prospect-bulk.server").assertBulkAnalysisCapacity};
type Context={supabase:any;userId:string}; // Same cross-table context as rover-scope.
const modeOf=(p:Record<string,unknown>):ResearchMode=>p["research_mode"]==="agency_audit"?"agency_audit":p["research_mode"]==="b2b_account"?"b2b_account":"local";
async function owner(input:{prospect_id:string;scope?:ScopeInput},context:Context,action:"read"|"edit"|"delete"|"create"="read"){
 const {resolveScope,prospectInScope}=await import("./rover-scope.server");const r=await resolveScope(context,input.scope,action);const prospect=await prospectInScope(r,input.prospect_id);return {r,prospect};
}
export async function readProspectPeople(input:{prospect_id:string;scope?:ScopeInput},context:Context){
 const {r,prospect}=await owner(input,context);
 const {applyScope}=await import("./rover-scope.server");
 // Read IDs with caller RLS first. The raw email column has no client grant, even if suppression changes later.
 const visible=await applyScope(r.read.from("prospect_people").select("id").eq("prospect_id",prospect.id),r.scope,context.userId).limit(100);
 if(visible.error)throw new Error("People unavailable");
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");const ids=(visible.data??[]).map((row:{id:string})=>row.id);
 const rows=ids.length?await supabaseAdmin.from("prospect_people").select("*").in("id",ids).eq("prospect_id",prospect.id):{data:[],error:null};if(rows.error)throw new Error("People unavailable");
 const {suppressionReason}=await import("./suppression.server");
 const people=await Promise.all((rows.data??[]).map(async p=>{const suppressed=Boolean(await suppressionReason(supabaseAdmin,r.scope,context.userId,{email:p.public_email,domain:new URL(p.source_url).hostname}));return {...p,public_email:suppressed?null:p.public_email,suppressed};}));
 const {getEntitlement}=await import("./entitlements.server");const ent=await getEntitlement(context.supabase,context.userId);let reason:string|null=null;
 if(!peopleAllowed(ent.plan))reason="Free includes roles to look for only. Upgrade to Starter for people extraction.";
 else if(!prospect["website"])reason="Add the company website before running people research.";
 else try{await (await import("./prospect-bulk.server")).assertBulkAnalysisCapacity(r.scope,context.userId,PEOPLE_COST);}catch{reason="Not enough analysis credits or client allowance unavailable.";}
 return {people,roles:roleSuggestions(modeOf(prospect)),cost:PEOPLE_COST,reason,canRemove:r.scope.kind==="personal"||["owner","admin","manager"].includes(r.role??""),aiConfigured:Boolean(process.env["LOVABLE_API_KEY"])};
}
export async function runProspectPeople(input:PeopleInput,context:Context,deps:PeopleDeps={}){
 const {r,prospect}=await owner(input,context,"edit");const {getEntitlement}=await import("./entitlements.server");const ent=await getEntitlement(context.supabase,context.userId);
 if(!peopleAllowed(ent.plan))throw new Error("Free includes role suggestions only. Upgrade to Starter for people extraction.");
 const website=prospect["website"];if(typeof website!=="string"||!website)throw new Error("Add the company website first.");
 const host=new URL(website).hostname.toLowerCase();if(/(^|\.)(linkedin\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com)$/.test(host))throw new Error("Use the company's own website. Social scraping is not allowed.");
 const {assertBulkAnalysisCapacity}=await import("./prospect-bulk.server");await (deps.capacity??assertBulkAnalysisCapacity)(r.scope,context.userId,PEOPLE_COST);
 const {chargeUsage}=await import("./rover-scope.server");
 return (deps.charge??chargeUsage)(r.scope,context.userId,"analysis",`people:${input.request_id}`,prospect.id,async()=>{
  const crawl=await crawlResearch(website,INTERNAL_PAGE_LIMITS[ent.plan],deps);
  const deterministic=verifyPeople(crawl.pages.flatMap(parsePeople),crawl.pages);
  // Only a secondary pass, using unresolved pages; configured state is explicit, never a pretend model result.
  const remaining=crawl.pages.filter(p=>!deterministic.some(person=>person.source_url===p.url));
  const generate=deps.generate??(process.env["LOVABLE_API_KEY"]?(await import("./prospect-people-ai.server")).extractPeopleAI:null);
  const extra=generate&&remaining.length?verifyPeople(await generate(remaining),remaining):[];
  const people=verifyPeople([...deterministic,...extra],crawl.pages).slice(0,100);
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {data,error}=await supabaseAdmin.rpc("prospect_people_command",{_prospect:prospect.id,_actor:context.userId,_action:"save",_data:people as never});
  if(error)throw new Error("People could not be saved; no credits charged");
  // A completed permitted crawl with no people is still a successful research result; suggestions remain distinct.
  return {charge:true,value:{result:data,people_found:people.length,pages_read:crawl.pages.length}};
 });
}
export async function removeProspectPerson(input:{prospect_id:string;id:string;scope?:ScopeInput},context:Context){
 const {prospect}=await owner(input,context,"delete");const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const {error}=await supabaseAdmin.rpc("prospect_people_command",{_prospect:prospect.id,_actor:context.userId,_action:"remove",_data:{id:input.id}});if(error)throw new Error("Person could not be removed");return {ok:true};
}
export async function copyProspectPerson(input:{prospect_id:string;id:string;scope?:ScopeInput},context:Context){
 const {r,prospect}=await owner(input,context,"create");const {people}=await readProspectPeople(input,context);const person=people.find(p=>p.id===input.id);if(!person)throw new Error("Person not found");
 if(person.suppressed)throw new Error("Suppressed person cannot be added to contacts");
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");const {applyScope,scopedInsertValues}=await import("./rover-scope.server");
 const prior=await applyScope(r.read.from("contacts").select("id").eq("prospect_id",prospect.id).eq("full_name",person.full_name).eq("title",person.role_title),r.scope,context.userId).limit(1);if(prior.error)throw new Error("Contacts unavailable");if(prior.data?.length)return {ok:true};
 const {error}=await supabaseAdmin.from("contacts").insert({...scopedInsertValues(r.scope,context.userId),prospect_id:prospect.id,full_name:person.full_name,title:person.role_title,email:person.public_email,phone:person.public_phone,source:"company_public",verification:"company_published",is_primary:false});if(error)throw new Error("Could not add person to contacts");return {ok:true};
}
/** Paginated, suppression-checked export for org owners/admins; does not expose removal hashes as identities. */
export async function exportOrgPeople(orgId:string,context:Context){
 const {data:role,error}=await context.supabase.rpc("workspace_role",{_org:orgId});if(error||!["owner","admin"].includes(role))throw new Error("Owner or admin required");
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");const {suppressionReason}=await import("./suppression.server");const rows:unknown[]=[];let cursor:string|null=null;
 for(;;){let q=supabaseAdmin.from("prospect_people").select("*").eq("org_id",orgId).order("id").limit(500);if(cursor)q=q.gt("id",cursor);const page=await q;if(page.error)throw new Error("People export unavailable");if(!page.data?.length)break;for(const p of page.data){if(!p.space_id)continue;const suppressed=await suppressionReason(supabaseAdmin,{kind:"client",orgId,spaceId:p.space_id},context.userId,{email:p.public_email,domain:new URL(p.source_url).hostname});rows.push({...p,public_email:suppressed?null:p.public_email,suppressed:Boolean(suppressed)});}cursor=page.data.at(-1)!.id;}
 await context.supabase.rpc("audit_org_export",{_org:orgId,_count:rows.length});return {people:rows};
}
