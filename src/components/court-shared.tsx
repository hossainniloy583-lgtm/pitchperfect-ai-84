import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { courtSummary, checkDraft } from '@/lib/court-phase3.functions';
import { needsAttention } from '@/lib/verify/phase3';
import { Button } from './ui/button';
import { toast } from 'sonner';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { recordProspectActivity } from '@/lib/workflow.functions';
import { Copy, CheckCircle2 } from 'lucide-react';
export function useCourtDocket(){const fetch=useServerFn(courtSummary);return useQuery({queryKey:['court-summary'],queryFn:()=>fetch(),staleTime:30000});}
export function CourtQueue(){const {data}=useCourtDocket();const rows=(data?.rows??[]).filter(needsAttention);return <section className="surface p-5"><h2 className="font-semibold">Waiting on you <span className="text-muted-foreground">{rows.length}</span></h2><ul className="mt-3 divide-y divide-border">{rows.slice(0,8).map(r=><li key={r.id} className="py-3 text-sm"><p className="truncate font-medium">{r.title}</p><p className="text-xs text-muted-foreground">{r.criticals} critical · {r.warnings} warning</p><Button asChild size="sm" variant="ghost"><Link to="/verifier" search={{case:r.id}}>Review in court</Link></Button></li>)}</ul>{!rows.length&&<p className="mt-3 text-sm text-muted-foreground">No decisions waiting.</p>}</section>;}
export function CourtBadge({prospectId,channel}:{prospectId:string;channel?:string}){const {data}=useCourtDocket();const v=(data?.rows??[]).find(r=>r.prospect_id===prospectId&&(!channel||r.title===`${channel} outreach`));const label=!v?'Not checked':v.verdict==='pass'?'Verified':v.verdict==='pass_with_warnings'?'Warnings':'Needs fixes';return <Button asChild size="sm" variant="ghost" className="h-auto whitespace-normal px-1 py-1 text-xs"><Link to="/verifier" search={v?{case:v.id}:{}}>{label} · Review in court</Link></Button>;}
export function DraftActions({prospectId,channel,body,beforeCheck,onSent}:{prospectId:string;channel:string;body:string;beforeCheck?:()=>Promise<void>;onSent?:()=>Promise<void>}) {
  const check=useServerFn(checkDraft),record=useServerFn(recordProspectActivity),qc=useQueryClient();
  const [busy,setBusy]=useState(false);
  const {data:clientApproval}=useQuery({queryKey:['client-approval',prospectId,channel,body],queryFn:()=>check({data:{prospectId,channel,trigger:'open',expectedBody:body}}),staleTime:30000});
  async function act(trigger:'copy'|'send') {
    setBusy(true);
    try {
      await beforeCheck?.();
      const result=await check({data:{prospectId,channel,trigger,expectedBody:body}});
      if(trigger==='copy'){await navigator.clipboard.writeText(result.body);toast.success('Copied');}
      else if(onSent) await onSent();
      else {await record({data:{prospectId,channel,kind:'sent'}});toast.success('Marked as sent');await qc.invalidateQueries({queryKey:['prospects']});}
    } catch(e){toast.error(e instanceof Error?e.message:'Draft check failed.');}
    finally {setBusy(false);await Promise.all([qc.invalidateQueries({queryKey:['court-summary']}),qc.invalidateQueries({queryKey:['court-attention']})]);}
  }
  return <>{clientApproval?.clientApproved&&<span className="self-center text-xs text-success">Client approved</span>}<Button size="sm" variant="outline" disabled={busy||!body.trim()} onClick={()=>act('copy')}><Copy className="size-3.5"/>Copy</Button><Button size="sm" variant="outline" disabled={busy||!body.trim()} onClick={()=>act('send')}><CheckCircle2 className="size-3.5"/>Mark as sent</Button></>;
}
export function DraftOpenCheck({prospectId,channel,body}:{prospectId:string;channel:string;body:string}) {
  const check=useServerFn(checkDraft),qc=useQueryClient();
  useEffect(()=>{if(!body.trim())return;void check({data:{prospectId,channel,trigger:'open',expectedBody:body}}).then(()=>qc.invalidateQueries({queryKey:['court-summary']})).catch(()=>undefined);},[prospectId,channel,body,check,qc]);
  return null;
}
export function CourtBriefLine(){const {data}=useCourtDocket();const n=(data?.rows??[]).filter(r=>r.status==='pending'&&['revision_required','insufficient_evidence'].includes(r.verdict)).length;return <Link to="/verifier" className="block py-2 text-xs text-muted-foreground">{n} drafts need fixes in Verifier Court</Link>;}