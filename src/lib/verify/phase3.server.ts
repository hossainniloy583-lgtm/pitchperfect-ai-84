import { courtStats, suggestionRules, writerFailures } from './stats';
import { needsAttention } from './phase3';
import { loadRulebook, bumpRulebook, courtMissionId, audit } from './verify.server';
import { BUILTIN_RULES, ruleName, validateOverride } from './rules';
import { applyScope, type Scope } from '../rover-scope';
const PERSONAL: Scope = { kind: 'personal' };
async function db(){return (await import('@/integrations/supabase/client.server')).supabaseAdmin;}
export async function courtDocketForUser(userId: string, scope: Scope = PERSONAL) {
  const sb=await db();
  const {data,error}=await applyScope(sb.from('verifications').select('id,source_id,source_kind,title,prospect_id,mission_id,status,verdict,author_agent,ai_checked,checked_at,verification_findings(severity,resolved)'),scope,userId).neq('status','superseded').order('checked_at',{ascending:false}).limit(200);
  if(error)throw new Error('Could not load court cases.');
  return (data??[]).map(v=>{const open=(v.verification_findings??[]).filter(f=>f.resolved==='open');return {...v,criticals:open.filter(f=>f.severity==='critical').length,warnings:open.filter(f=>f.severity==='warning').length};});
}
export async function courtAnalytics(userId:string,days:number,scope:Scope=PERSONAL) {
  const sb=await db(),since=new Date(Date.now()-30*86400000).toISOString();
  const {data:cases,error}=await applyScope(sb.from('verifications').select('id,user_id,source_id,verdict,rounds,status,author_agent,checked_at,decided_at'),scope,userId).gte('checked_at',since).limit(10000);
  if(error)throw new Error('Could not load court stats.');
  // Findings of the cases above (already in scope); personal also keeps the old owner filter.
  let fq=sb.from('verification_findings').select('verification_id,user_id,rule,severity,resolved,resolved_at').in('verification_id',(cases??[]).map(v=>v.id));
  if(scope.kind==='personal')fq=fq.eq('user_id',userId);
  const {data:findings,error:fe}=await fq.limit(20000);
  if(fe)throw new Error('Could not load court stats.');
  if(scope.kind==='client'){
    // Client stats count every case in that client account; personal suggestions/learning don't apply here.
    const all='client',cs=(cases??[]).map(v=>({...v,user_id:all})),fs2=(findings??[]).map(f=>({...f,user_id:all}));
    return {...courtStats(all,cs,fs2,days),suggestions:[]};
  }
  for(const s of suggestionRules(findings??[],userId)) await sb.from('verifier_suggestions').upsert({user_id:userId,...s},{onConflict:'user_id,rule',ignoreDuplicates:true});
  const {data:suggestions}=await sb.from('verifier_suggestions').select('id,rule,count,status').eq('user_id',userId).eq('status','pending');
  // Writer learning is idempotent per rule and respects the learning switch; failures here never block stats.
  await learnCourtFailures(userId).catch(() => null);
  return {...courtStats(userId,cases??[],findings??[],days),suggestions:suggestions??[]};
}
export async function decideSuggestion(userId:string,id:string,accept:boolean) {
  const sb=await db();const {data:s}=await sb.from('verifier_suggestions').select('*').eq('id',id).eq('user_id',userId).eq('status','pending').maybeSingle();
  if(!s)throw new Error('Suggestion no longer available.');
  const rule=BUILTIN_RULES.find(r=>r.id===s.rule&&!r.locked&&r.severity==='warning');
  if(!rule)throw new Error('This rule cannot be adjusted.');
  if(accept){const clean=validateOverride(s.rule,{enabled:false}),book=await loadRulebook(sb,userId);await bumpRulebook(userId,{...book.overrides,[s.rule]:clean});}
  await sb.from('verifier_suggestions').update({status:accept?'accepted':'dismissed'}).eq('id',id).eq('user_id',userId).eq('status','pending');
  await audit(userId,null,accept?'suggestion_accept':'suggestion_dismiss',s.rule);
  return {ok:true};
}
export async function learnCourtFailures(userId:string) {
  const sb=await db();const {data:cases}=await sb.from('verifications').select('id,user_id,source_id,prospect_id,mission_id,verdict,rounds,status,author_agent,checked_at,decided_at').eq('user_id',userId).is("org_id", null).gte('checked_at',new Date(Date.now()-14*86400000).toISOString()).limit(2000);
  const {data:findings}=await sb.from('verification_findings').select('verification_id,user_id,rule,severity,resolved,resolved_at').eq('user_id',userId).in('verification_id',(cases??[]).map(v=>v.id)).limit(10000);
  const {data:settings}=await sb.from('desk_settings').select('learning_off').eq('user_id',userId).maybeSingle();
  const {learningOn,sanitizeLearnedNote}=await import('../agents/learning');
  const {enforceAction,prospectOptedOut}=await import('../agents/guardrails.server');
  for(const g of writerFailures(userId,cases??[],findings??[])) {
    if(!learningOn(settings?.learning_off as string[]|null,g.agent))continue;
    const relevant=(cases??[]).filter(v=>g.caseIds.includes(v.id));
    if((await Promise.all(relevant.map(v=>prospectOptedOut(userId,v.prospect_id)))).some(Boolean))continue;
    const kind=`court:${g.rule}`;
    const {data:existing}=await sb.from('agent_notes').select('id').eq('user_id',userId).eq('agent_id',g.agent).eq('learned_from_kind',kind).maybeSingle();if(existing)continue;
    const body=sanitizeLearnedNote(`Recent drafts failed: ${ruleName(g.rule)??'unsupported claim'}. Use only supported facts and remove unsupported statements.`);if(!body)continue;
    try{await enforceAction(userId,relevant[0]?.mission_id??await courtMissionId(userId),g.agent,'note_write',{body});await sb.from('agent_notes').insert({user_id:userId,agent_id:g.agent,body,source:'learned',learned_from_kind:kind,learned_from_id:g.caseIds[0]??null,learned_from_cases:g.caseIds});}catch{/* Pause, policy and notebook limits remain authoritative. */}
  }
}
export async function recentFailureSummary(userId:string,agent:string,prospectId:string|null,scope:Scope=PERSONAL) {
  const sb=await db();const {data:vs}=await applyScope(sb.from('verifications').select('id'),scope,userId).eq('author_agent',agent).eq('prospect_id',prospectId??'00000000-0000-0000-0000-000000000000').gte('checked_at',new Date(Date.now()-14*86400000).toISOString()).limit(100);
  const {data:fs}=await sb.from('verification_findings').select('rule').in('verification_id',(vs??[]).map(v=>v.id)).neq('severity','info');
  const counts=new Map<string,number>();for(const f of fs??[])counts.set(f.rule,(counts.get(f.rule)??0)+1);
  const {fenceUntrusted}=await import('../agents/guardrails');
  return fenceUntrusted({recentFailures:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([rule,count])=>({rule:ruleName(rule)??rule,count}))});
}
export async function courtAttentionCount(userId:string,scope:Scope=PERSONAL){return (await courtDocketForUser(userId,scope)).filter(needsAttention).length;}
/** Fenced recent-failure summary for writer/manager prompts; empty when learning is off for that agent. */
export async function writerGuidance(userId:string,agent:string,prospectId:string|null,scope:Scope=PERSONAL) {
  const sb=await db();
  const {data:settings}=await sb.from('desk_settings').select('learning_off').eq('user_id',userId).maybeSingle();
  const {learningOn}=await import('../agents/learning');
  if(!learningOn(settings?.learning_off as string[]|null,agent))return "";
  return recentFailureSummary(userId,agent,prospectId,scope);
}