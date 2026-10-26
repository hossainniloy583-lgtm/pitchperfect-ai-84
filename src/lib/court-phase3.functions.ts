import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
export const courtSummary=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{const c=await import('./verify/phase3.server');return {rows:await c.courtDocketForUser(context.userId)};});
export const courtAttention=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{const c=await import('./verify/phase3.server');return {count:await c.courtAttentionCount(context.userId)};});
export const getCourtStats=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((d:{days:number})=>z.object({days:z.union([z.literal(7),z.literal(30)])}).parse(d)).handler(async({data,context})=>{const c=await import('./verify/phase3.server');return c.courtAnalytics(context.userId,data.days);});
export const reviewSuggestion=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((d:{id:string;accept:boolean})=>z.object({id:z.string().uuid(),accept:z.boolean()}).parse(d)).handler(async({data,context})=>{const {enforceRateLimit}=await import('./rate-limit.server');await enforceRateLimit(context.userId,'write');const c=await import('./verify/phase3.server');return c.decideSuggestion(context.userId,data.id,data.accept);});
export const setAiMode=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((d:{mode:string})=>z.object({mode:z.enum(['on_open','always','before_send'])}).parse(d)).handler(async({data,context})=>{const {enforceRateLimit}=await import('./rate-limit.server');await enforceRateLimit(context.userId,'write');const c=await import('./verify/verify.server');const book=await c.bumpRulebook(context.userId,undefined,data.mode);await c.audit(context.userId,null,'rulebook',`ai_mode:${data.mode}`);return {version:book.version};});
export const checkDraft=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((d:{prospectId:string;channel:string;trigger:string})=>z.object({prospectId:z.string().uuid(),channel:z.string().max(40),trigger:z.enum(['open','copy','send','approve'])}).parse(d)).handler(async({data,context})=>{
  const {enforceRateLimit}=await import('./rate-limit.server');await enforceRateLimit(context.userId,'write');
  const c=await import('./verify/verify.server'),p=await import('./verify/phase3');
  const book=await c.loadRulebook(context.supabase,context.userId);
  const r=await c.verifyOutreach(context.userId,data.prospectId,data.channel,p.shouldDoubleCheck(book.aiMode??'on_open',data.trigger));
  const {data:msg}=await context.supabase.from('outreach_messages').select('id,content').eq('user_id',context.userId).eq('prospect_id',data.prospectId).eq('channel',data.channel).maybeSingle();
  if(!r||!msg)throw new Error('Draft not found.');
  if(data.trigger==='copy'||data.trigger==='send'||data.trigger==='approve')await c.assertSendable(context.userId,'outreach_message',msg.id,msg.content,()=>c.verifyOutreach(context.userId,data.prospectId,data.channel,true));
  return {id:r.id,verdict:r.verdict};
});