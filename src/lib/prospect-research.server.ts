import type { ScopeInput } from "./rover-scope";
import { INTERNAL_PAGE_LIMITS, RESEARCH_COST, filterResearchClaims, researchAllowed, type ResearchMode, type ResearchPage, type ResearchReport, type ResearchSignal } from "./prospect-research";
import { computeFitEstimate, computeTimingEstimate, type IdealClientBrief } from "./scoring";
import { crawlResearch, type CrawlDependencies } from "./prospect-research-crawl.server";

const emptyBrief: IdealClientBrief = {industry:"",size:"",services:"",location:""};
export type ResearchInput = { prospect_id: string; research_mode: ResearchMode; request_id: string; ideal_client_brief?: IdealClientBrief; reviews?: { text: string; url: string; source_date?: string }; scope?: ScopeInput };
export type ResearchDependencies = CrawlDependencies & { generate?: (pages: ResearchPage[], mode: ResearchMode) => Promise<unknown[]>; charge?: typeof import("./rover-scope.server").chargeUsage; capacity?: typeof import("./prospect-bulk.server").assertBulkAnalysisCapacity };

/** Grounded baseline reports need no extra provider: describe exactly the fetched evidence, not guessed company data. */
export function buildResearchReport(pages: ResearchPage[], mode: ResearchMode, reviews?: ResearchInput["reviews"]): ResearchReport {
  const claims: unknown[]=[]; const signals: ResearchSignal[]=[];
  for (const page of pages) {
    const source={url:page.url,fetched_at:page.fetched_at,source_date:page.source_date};
    const add=(text:string,status:"observed"|"inferred",quote:string) => claims.push({text,status,quote,sources:[source]});
    if(page.title) add(`Page title: ${page.title}`,"observed",page.title);
    const excerpt=page.text.slice(0,350); if(excerpt) add(`Company source excerpt: ${excerpt}`,"observed",excerpt);
    if(/careers|jobs/i.test(new URL(page.url).pathname)) {
      const jobs=[...page.html.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(m=>({href:m[1]??"",text:(m[2]??"").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim()})).filter(a=>a.text && /engineer|designer|manager|developer|sales|analyst|associate|apply/i.test(a.text));
      for(const job of jobs.slice(0,10)) { signals.push({kind:"hiring",title:job.text.slice(0,160),url:page.url,observed_at:page.fetched_at,source_date:page.source_date,detail:"Job link visible on company careers page; active status unverified"}); add(`Careers page lists: ${job.text.slice(0,160)}`,"observed",job.text); }
    }
    for(const [tool,pattern] of [["Google Analytics",/googletagmanager\.com|google-analytics\.com/i],["WordPress",/wp-content|wp-includes/i],["Shopify",/cdn\.shopify\.com/i],["HubSpot",/js\.hs-scripts\.com/i]] as const) {
      if(pattern.test(page.html)) signals.push({kind:"tech",title:`${tool} markup hint`,url:page.url,observed_at:page.fetched_at,source_date:null,detail:"Script or markup signature present in static HTML; use not confirmed"});
    }
    if(mode==="agency_audit") {
      add(`Static HTML fetch took ${Math.round(page.elapsed_ms)} ms; this is not a rendered speed or Core Web Vitals test`,"inferred","");
      if(!/<meta[^>]+name=["']description/i.test(page.html)) add("A meta description was not detected in this fetched HTML; check rendered markup before recommending SEO work", "inferred", "");
      if(!/mailto:|tel:|<form|book|contact|schedule/i.test(page.html)) add("A contact or booking path was not detected in this page snapshot; a conversion-path review may be useful", "inferred", "");
      if(/facebook\.com|instagram\.com|linkedin\.com/i.test(page.html)) add("Social links appear in the fetched markup; profile activity was not researched", "inferred", "");
      add("Suggested service angle: review this page's source-backed SEO and conversion findings against your confirmed services", "inferred", "");
    }
    if(mode==="b2b_account") {
      add("Possible buying roles to validate: functional team lead and budget owner; no individuals or titles were looked up", "inferred", "");
      add("Likely pain is unknown until confirmed with the company; use the sourced product and service description to validate fit", "inferred", "");
    }
    if(mode==="local") {
      const contact=page.html.match(/(?:mailto:|tel:)[^"'<>\s]+/g)??[];
      for(const channel of [...new Set(contact)].slice(0,5)) add(`Contact channel in markup: ${channel}`,"inferred","");
      add("Location and opening hours should be confirmed from the company source excerpt; omitted details are unknown", "inferred", "");
    }
  }
  const manualPages: ResearchPage[] = [];
  if(reviews) {
    const observed_at = new Date().toISOString();
    signals.push({kind:"reviews",title:"Provided review excerpt",url:reviews.url,observed_at,source_date:reviews.source_date??null,detail:reviews.text.slice(0,500)});
    manualPages.push({url:reviews.url,fetched_at:observed_at,source_date:reviews.source_date??null,title:"Manually provided review source (not crawled)",text:reviews.text,html:"",elapsed_ms:0,rendered:false});
    claims.push({text:`Provided review excerpt (not independently verified): ${reviews.text.slice(0,500)}`,status:"observed",quote:reviews.text.slice(0,500),sources:[{url:reviews.url,fetched_at:observed_at,source_date:reviews.source_date??null}]});
  }
  return {claims:filterResearchClaims(claims,[...pages,...manualPages]),pages:pages.map(({text:_text,html:_html,...page})=>page),signals,research_mode:mode,rendering:"Rendered pages unavailable · static HTML only",news:"News: not configured"};
}

export async function runProspectResearch(input: ResearchInput, context: {supabase:any;userId:string}, deps: ResearchDependencies={}) {
  const {resolveScope,prospectInScope,chargeUsage,applyScope}=await import("./rover-scope.server");
  const r=await resolveScope(context,input.scope,"edit");
  const prospect=await prospectInScope(r,input.prospect_id);
  const {getEntitlement}=await import("./entitlements.server");
  const ent=await getEntitlement(context.supabase,context.userId);
  if(!researchAllowed(ent.plan,input.research_mode)) throw new Error("Free allows Local research only. Upgrade to use this mode.");
  if(typeof prospect["website"]!=="string" || !prospect["website"]) throw new Error("Add a website before running research.");
  const {assertBulkAnalysisCapacity}=await import("./prospect-bulk.server");
  await (deps.capacity??assertBulkAnalysisCapacity)(r.scope,context.userId,RESEARCH_COST);
  // A single page group is a single billable action. Throwing releases its reservation with a ledger record.
  return (deps.charge??chargeUsage)(r.scope,context.userId,"analysis",`research:${input.request_id}`,prospect.id,async()=>{
    const crawl=await crawlResearch(prospect["website"] as string,INTERNAL_PAGE_LIMITS[ent.plan],deps);
    const report=buildResearchReport(crawl.pages,input.research_mode,input.reviews);
    if(deps.generate) report.claims=filterResearchClaims(await deps.generate(crawl.pages,input.research_mode),crawl.pages);
    if(!report.claims.length) throw new Error("No sourced claims survived verification; no credits charged");
    // A first-ever tool hint is not a change. Compare only two actually fetched snapshots of the same URL.
    const previous = await applyScope(r.read.from("prospect_research_runs").select("report").eq("prospect_id",prospect.id),r.scope,context.userId).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(previous.error) throw new Error("Previous research unavailable; no credits charged");
    const old = previous.data?.report as ResearchReport | undefined;
    for(const hint of report.signals.filter(signal=>signal.kind==="tech")) {
      if(old?.pages?.some(p=>p.url===hint.url) && !old.signals?.some(s=>s.kind==="tech" && s.url===hint.url && s.title===hint.title)) report.signals.push({...hint,kind:"tool_change",title:`New ${hint.title}`,detail:"Markup signature appeared since the previous fetched snapshot; actual adoption unverified"});
    }
    const brief=input.ideal_client_brief??emptyBrief;
    // Website excerpts, not a model's numeric score, are the source for fit comparisons.
    const company={industry:String(prospect["industry"]??""),size:crawl.pages.map(p=>p.text).join(" "),services:crawl.pages.map(p=>p.text).join(" "),location:[prospect["city"],prospect["country"]].filter(Boolean).join(", ")};
    const sources=crawl.pages.map(p=>({url:p.url,fetched_at:p.fetched_at,source_date:p.source_date}));
    // User-entered industry/location have no website proof until the corresponding text appears there.
    const text=company.services.toLowerCase(); if(!text.includes(company.industry.toLowerCase())) company.industry=""; if(!text.includes(company.location.toLowerCase())) company.location="";
    const fit=computeFitEstimate(brief,company,sources), timing=computeTimingEstimate(report.signals,new Date().toISOString());
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:run,error}=await supabaseAdmin.rpc("research_save",{_prospect:prospect.id,_actor:context.userId,_mode:input.research_mode,_report:report as never,_brief:brief as never,_failures:crawl.failures as never,_fit:fit.score,_timing:timing.score,_factors:{fit:fit.factors,timing:timing.factors} as never});
    if(error) throw new Error("Research could not be saved; reservation released");
    return {charge:true,value:{run_id:run,fit:fit.score,timing:timing.score,pages_read:crawl.pages.length}};
  });
}
