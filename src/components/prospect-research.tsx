import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getProspectResearch, rerunProspectResearch } from "@/lib/prospect-research.functions";
import { MODE_LABELS, RESEARCH_MODES, claimSchema, researchUrlSchema, type ResearchMode } from "@/lib/prospect-research";
import type { ScopeInput } from "@/lib/rover-scope";
import type { IdealClientBrief } from "@/lib/scoring";
import type { Database } from "@/integrations/supabase/types";

type SignalRow = Database["public"]["Tables"]["prospect_signals"]["Row"];

const factorSchema=z.object({key:z.string(),points:z.number(),maximum:z.number(),reason:z.string(),sources:z.array(z.object({url:researchUrlSchema,fetched_at:z.string(),source_date:z.string().nullable().optional()}))});
const factorsSchema=z.object({fit:z.array(factorSchema).default([]),timing:z.array(factorSchema).default([])});
const reportSchema=z.object({claims:z.array(claimSchema),pages:z.array(z.object({url:researchUrlSchema,fetched_at:z.string(),rendered:z.boolean()})),rendering:z.string(),news:z.string()});
const stamp=(value:string)=>new Date(value).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"});
export function ProspectResearch({prospect,scope,scopeKey}:{prospect:{id:string;website:string|null;research_mode:string;fit_score:number|null;timing_score:number|null;scored_at:string|null;score_factors:unknown};scope:ScopeInput;scopeKey:string}) {
 const qc=useQueryClient(),read=useServerFn(getProspectResearch),run=useServerFn(rerunProspectResearch);
 const [mode,setMode]=useState<ResearchMode>(RESEARCH_MODES.includes(prospect.research_mode as ResearchMode)?prospect.research_mode as ResearchMode:"local");
 const [brief,setBrief]=useState<IdealClientBrief>({industry:"",size:"",services:"",location:""});
 const [review,setReview]=useState(""),[reviewUrl,setReviewUrl]=useState(""),[reviewDate,setReviewDate]=useState("");
 const research=useQuery({queryKey:["prospect-research",prospect.id,scopeKey],queryFn:()=>read({data:{prospect_id:prospect.id,scope}}),retry:false});
 const mutation=useMutation({mutationFn:run,onSuccess:async()=>{toast.success("Research saved with sources");await Promise.all([qc.invalidateQueries({queryKey:["prospect-research",prospect.id]}),qc.invalidateQueries({queryKey:["prospect",prospect.id]}),qc.invalidateQueries({queryKey:["prospects"]}),qc.invalidateQueries({queryKey:["me"]})]);},onError:(error)=>toast.error(error instanceof Error?error.message:"Research unavailable")});
 const data=research.data,latest=data?.runs[0],parsed=reportSchema.safeParse(latest?.report),report=parsed.success?parsed.data:null;
 const parsedFactors=factorsSchema.safeParse(prospect.score_factors),factors=parsedFactors.success?parsedFactors.data:{fit:[],timing:[]};
 const reason=research.isPending?"Checking research availability…":research.isError?"Research unavailable. Retry loading before running.":!prospect.website?"Add a website before running research.":!data?.allowedModes.includes(mode)?"Your plan does not allow this mode. Upgrade or select Local business.":data.creditReason;
 const start=()=>{if(reason||mutation.isPending)return;if(review.trim()&&!researchUrlSchema.safeParse(reviewUrl).success){toast.error("Add an HTTP or HTTPS source URL for the provided reviews");return;}mutation.mutate({data:{prospect_id:prospect.id,research_mode:mode,request_id:crypto.randomUUID(),scope,ideal_client_brief:brief,...(review.trim()?{reviews:{text:review.trim(),url:reviewUrl,...(reviewDate?{source_date:new Date(reviewDate).toISOString()}: {})}}:{})}});};
 return <section aria-label="Deep research" className="mt-5 min-w-0 space-y-5 rounded-xl border border-border p-4 sm:p-6">
  <div><h2 className="text-lg font-semibold">Deep research</h2><p className="mt-1 text-sm text-muted-foreground">Company sources, dated signals and transparent estimates. Unknown facts stay unknown.</p></div>
  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
   <Select value={mode} onValueChange={value=>setMode(value as ResearchMode)} disabled={mutation.isPending}><SelectTrigger aria-label="Research mode"><SelectValue /></SelectTrigger><SelectContent>{RESEARCH_MODES.map(value=><SelectItem key={value} value={value}>{MODE_LABELS[value]}{data&&!data.allowedModes.includes(value)?" · Upgrade required":""}</SelectItem>)}</SelectContent></Select>
   <Button onClick={start} disabled={Boolean(reason)||mutation.isPending}>{mutation.isPending?"Researching…":`Re-run research · ${data?.cost??1} credit`}</Button>
  </div>
  {reason&&<p role="status" className="text-sm text-muted-foreground">{reason}</p>}
  {research.isError&&<Button variant="outline" onClick={()=>research.refetch()}>Retry research loading</Button>}
  <p className="text-xs text-muted-foreground">Homepage + up to {data?.internalPageLimit??"your plan's limit of"} internal pages. {data?.rendering??"Rendered pages unavailable"} · {data?.news??"News: not configured"}</p>
  <details><summary className="cursor-pointer text-sm font-medium">Ideal-client brief & provided reviews</summary><p className="mt-3 text-xs text-muted-foreground">Fit compares your criteria with sourced company text. Reviews are manual only; no review sites are scraped.</p><div className="mt-3 grid gap-3 sm:grid-cols-2">{(["industry","size","services","location"] as const).map(key=><label key={key} className="text-sm capitalize">{key}<Input aria-label={`Ideal-client ${key}`} className="mt-1" value={brief[key]} maxLength={key==="services"?500:200} onChange={e=>setBrief({...brief,[key]:e.target.value})}/></label>)}</div><label className="mt-3 block text-sm">Provided review text<Textarea aria-label="Provided review text" value={review} maxLength={5000} onChange={e=>setReview(e.target.value)} className="mt-1" /></label><div className="mt-3 grid gap-3 sm:grid-cols-2"><Input aria-label="Review source URL" placeholder="https://…" value={reviewUrl} onChange={e=>setReviewUrl(e.target.value)} /><Input aria-label="Review source date" type="date" value={reviewDate} onChange={e=>setReviewDate(e.target.value)} /></div></details>
  <div className="grid gap-4 sm:grid-cols-2">{(["fit","timing"] as const).map(key=><div key={key} className="min-w-0 rounded-lg bg-secondary/50 p-4"><h3 className="font-medium capitalize">{key} · estimate</h3><p className="mt-2 text-2xl font-semibold">{(key==="fit"?prospect.fit_score:prospect.timing_score)??"—"}<span className="text-sm font-normal text-muted-foreground"> / 100</span></p><ul className="mt-3 space-y-3 text-xs">{factors[key].map(f=><li key={f.key}><strong className="capitalize">{f.key} · {f.points}/{f.maximum}</strong><p className="mt-1 text-muted-foreground">{f.reason}</p>{f.sources.map((s,index)=><a key={index} href={s.url} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-primary">Source · {stamp(s.source_date??s.fetched_at)}</a>)}</li>)}</ul></div>)}</div>
  {prospect.scored_at&&<p className="text-xs text-muted-foreground">Estimated {stamp(prospect.scored_at)}</p>}
  {report?<><div><h3 className="font-medium">Pages read · {report.pages.length}</h3><ul className="mt-2 space-y-2 text-sm">{report.pages.map(p=><li key={p.url} className="min-w-0"><a href={p.url} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline">{p.url}</a><p className="text-xs text-muted-foreground">Fetched {stamp(p.fetched_at)} · {p.rendered?"Rendered":"Static HTML"}</p></li>)}</ul></div><div><h3 className="font-medium">Source-grounded claims</h3><ul className="mt-3 space-y-4">{report.claims.map((claim,index)=><li key={index} className="min-w-0 border-l-2 border-border pl-3"><p className="break-words text-sm">{claim.text}</p><span className="text-xs capitalize text-muted-foreground">{claim.status}</span>{claim.sources.map((s,i)=><a key={i} href={s.url} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-xs text-primary">Source · {stamp(s.source_date??s.fetched_at)} · {s.url}{s.source_date?` · fetched ${stamp(s.fetched_at)}`:" · date not stated"}</a>)}</li>)}</ul></div></>:!research.isPending&&<p className="text-sm text-muted-foreground">No deep research report yet. Run research to read permitted company pages.</p>}
  <div><h3 className="font-medium">Signals</h3>{data?.signals.length?<ul className="mt-3 space-y-3">{data.signals.map((s: SignalRow)=><li key={s.id} className="min-w-0 rounded-lg border border-border p-3"><p className="break-words text-sm font-medium">{s.title}</p><p className="mt-1 break-words text-xs text-muted-foreground">{s.detail}</p><a href={/^https?:\/\//i.test(s.url)?s.url:undefined} target="_blank" rel="noopener noreferrer" className="mt-2 block break-all text-xs text-primary">Source · {stamp(s.source_date??s.observed_at)} · {s.url}</a><p className="mt-1 text-xs text-muted-foreground">Observed {stamp(s.observed_at)}{!s.source_date?" · source date not stated":""}</p></li>)}</ul>:<p className="mt-2 text-sm text-muted-foreground">No sourced signals recorded.</p>}</div>
 </section>;
}
