import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";
import { RESEARCH_MODES, RESEARCH_COST, INTERNAL_PAGE_LIMITS, researchAllowed, researchUrlSchema } from "./prospect-research";
const id=z.string().uuid();
export const researchInputSchema=z.object({prospect_id:id,research_mode:z.enum(RESEARCH_MODES),request_id:id,scope:scopeInput,ideal_client_brief:z.object({industry:z.string().max(200),size:z.string().max(200),services:z.string().max(500),location:z.string().max(200)}).optional(),reviews:z.object({text:z.string().trim().min(1).max(5000),url:researchUrlSchema,source_date:z.string().datetime().optional()}).optional()});
export const rerunProspectResearch=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>researchInputSchema.parse(input)).handler(async({data,context})=>(await import("./prospect-research.server")).runProspectResearch({
  prospect_id:data.prospect_id,research_mode:data.research_mode,request_id:data.request_id,
  ...(data.scope !== undefined ? {scope:data.scope} : {}),
  ...(data.ideal_client_brief !== undefined ? {ideal_client_brief:data.ideal_client_brief} : {}),
  ...(data.reviews !== undefined ? {reviews:{text:data.reviews.text,url:data.reviews.url,...(data.reviews.source_date !== undefined ? {source_date:data.reviews.source_date} : {})}} : {}),
},context));
export const getProspectResearch=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>z.object({prospect_id:id,scope:scopeInput}).parse(input)).handler(async({data,context})=>{
  const {resolveScope,prospectInScope,applyScope}=await import("./rover-scope.server");
  const r=await resolveScope(context,data.scope,"read"); await prospectInScope(r,data.prospect_id);
  const [runs,signals,ent]=await Promise.all([
    applyScope(r.read.from("prospect_research_runs").select("*").eq("prospect_id",data.prospect_id),r.scope,context.userId).order("created_at",{ascending:false}).limit(10),
    applyScope(r.read.from("prospect_signals").select("*").eq("prospect_id",data.prospect_id),r.scope,context.userId).order("observed_at",{ascending:false}).limit(100),
    import("./entitlements.server").then(m=>m.getEntitlement(context.supabase,context.userId)),
  ]);
  if(runs.error||signals.error) throw new Error("Research unavailable. Try again.");
  let creditReason:string|null=null;
  try { await (await import("./prospect-bulk.server")).assertBulkAnalysisCapacity(r.scope,context.userId,RESEARCH_COST); } catch { creditReason="Not enough analysis credits or client allowance unavailable"; }
  return {runs:runs.data??[],signals:signals.data??[],creditReason,cost:RESEARCH_COST,internalPageLimit:INTERNAL_PAGE_LIMITS[ent.plan],allowedModes:RESEARCH_MODES.filter(mode=>researchAllowed(ent.plan,mode)),rendering:"Rendered pages unavailable",news:"News: not configured"};
});
