import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

type Ctx = { supabase: unknown; userId: string };
async function scope(context: Ctx, action: 'read' | 'edit' = 'read') {
  const { resolveScope } = await import('./rover-scope.server');
  return resolveScope(context, undefined, action);
}

export const courtSummary = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await scope(context);
  const c = await import('./verify/phase3.server');
  return { rows: await c.courtDocketForUser(context.userId, r.scope) };
});
export const courtAttention = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await scope(context);
  const c = await import('./verify/phase3.server');
  return { count: await c.courtAttentionCount(context.userId, r.scope) };
});
export const getCourtStats = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: { days: number }) => z.object({ days: z.union([z.literal(7), z.literal(30)]) }).parse(d)).handler(async ({ data, context }) => {
  const r = await scope(context);
  const c = await import('./verify/phase3.server');
  return c.courtAnalytics(context.userId, data.days, r.scope);
});
/** Overrule suggestions tune the caller's personal rulebook only. */
export const reviewSuggestion = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: { id: string; accept: boolean }) => z.object({ id: z.string().uuid(), accept: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import('./rate-limit.server'); await enforceRateLimit(context.userId, 'write');
  const c = await import('./verify/phase3.server');
  return c.decideSuggestion(context.userId, data.id, data.accept);
});
export const setAiMode = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: { mode: string }) => z.object({ mode: z.enum(['on_open', 'always', 'before_send']) }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import('./rate-limit.server'); await enforceRateLimit(context.userId, 'write');
  const r = await scope(context, 'edit');
  if (r.scope.kind === 'client' && !['owner', 'admin'].includes(r.role ?? '')) throw new Error('Only agency owners and admins can change the agency rulebook.');
  const c = await import('./verify/verify.server');
  const book = await c.bumpRulebook(context.userId, undefined, data.mode, r.scope);
  await c.audit(context.userId, null, 'rulebook', `ai_mode:${data.mode}`);
  return { version: book.version };
});
export const checkDraft = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: { prospectId: string; channel: string; trigger: string; expectedBody?: string }) => z.object({ prospectId: z.string().uuid(), channel: z.string().max(40), trigger: z.enum(['open', 'copy', 'send', 'approve']), expectedBody: z.string().max(8000).optional() }).parse(d)).handler(async ({ data, context }) => {
  const { enforceRateLimit } = await import('./rate-limit.server'); await enforceRateLimit(context.userId, 'write');
  const r = await scope(context, data.trigger === 'open' ? 'read' : 'edit');
  const { applyScope } = await import('./rover-scope.server');
  const c = await import('./verify/verify.server'), p = await import('./verify/phase3');
  const book = await c.loadRulebook(context.supabase, context.userId, r.scope);
  const draft = () => applyScope(r.read.from('outreach_messages').select('id,content,client_approval_hash').eq('prospect_id', data.prospectId).eq('channel', data.channel), r.scope, context.userId).maybeSingle();
  const { data: before } = await draft();
  if (!before) throw new Error('Draft not found.');
  if (data.trigger === 'copy' || data.trigger === 'send' || data.trigger === 'approve') {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { assertProspectNotSuppressed } = await import('./suppression.server');
    await assertProspectNotSuppressed(supabaseAdmin, r.scope, context.userId, data.prospectId);
  }
  if (data.expectedBody !== undefined && before.content !== data.expectedBody) throw new Error('Draft changed. Save and review the latest version first.');
  const v = await c.verifyOutreach(context.userId, data.prospectId, data.channel, p.shouldDoubleCheck(book.aiMode ?? 'on_open', data.trigger), false, r.scope);
  const { data: msg } = await draft();
  if (!v || !msg) throw new Error('Draft not found.');
  if (msg.content !== before.content) throw new Error('Draft changed during review. Check the latest version again.');
  if (data.trigger === 'copy' || data.trigger === 'send' || data.trigger === 'approve') await c.assertSendable(context.userId, 'outreach_message', msg.id, msg.content, () => c.verifyOutreach(context.userId, data.prospectId, data.channel, true, false, r.scope), r.scope);
  if (data.trigger === 'send') { const { assertDraftSendIdentity } = await import('./sender-identities.server'); await assertDraftSendIdentity(context.supabase, context.userId, r.scope, msg.id); }
  const { bodyHash } = await import('./verify/verify');
  return { id: v.id, verdict: v.verdict, body: msg.content, clientApproved: msg.client_approval_hash === await bodyHash(msg.content.slice(0, 8000)) };
});
