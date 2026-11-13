import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Agency A1b: every lead-finder function follows the current account (resolveScope reads the browser's account
// header and re-checks the caller's role). Client rows are read through the caller's RLS client and written by the
// service role only after that check; Personal behaves exactly as before.
async function scoped(context: { supabase: unknown; userId: string }, action: "read" | "create" | "edit" | "delete" = "read") {
  const m = await import("./rover-scope.server");
  return { ...(await m.resolveScope(context, undefined, action)), applyScope: m.applyScope, scopedInsertValues: m.scopedInsertValues };
}

export const listLeadChats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const r = await scoped(context);
    const { data } = await r.applyScope(r.read.from("lead_chats").select("id, title, updated_at"), r.scope, r.userId)
      .order("updated_at", { ascending: false })
      .limit(50);
    return (data ?? []) as { id: string; title: string; updated_at: string }[];
  });

export const getLeadChat = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const r = await scoped(context);
    const [chat, msgs, leads] = await Promise.all([
      r.applyScope(context.supabase.from("lead_chats").select("*"), r.scope, r.userId).eq("id", data.id).maybeSingle(),
      context.supabase.from("lead_chat_messages").select("*").eq("chat_id", data.id).order("created_at"),
      r.applyScope(context.supabase.from("leads").select("*"), r.scope, r.userId).eq("chat_id", data.id).order("created_at"),
    ]);
    if (!chat.data) throw new Error("Chat not found");
    // Never send contact details for leads that have not been revealed.
    const safe = (leads.data ?? []).map((l) => (l.revealed ? l : { ...l, email: null, phone: null, email_status: null }));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { annotateSuppressions } = await import("./suppression.server");
    const annotated = await annotateSuppressions(supabaseAdmin, r.scope, context.userId, safe);
    return { chat: chat.data, messages: chat.data ? msgs.data ?? [] : [], leads: annotated };
  });

export const deleteLeadChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const r = await scoped(context, "delete");
    await r.applyScope(r.write.from("lead_chats").delete(), r.scope, r.userId).eq("id", data.id);
    return { ok: true };
  });

export const getLeadUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { ensureUsage } = await import("./usage.server");
    const u = await ensureUsage(context.userId);
    return { used: u.lead_reveals_used ?? 0, limit: u.lead_reveal_limit ?? 50 };
  });

const JOB_COLUMNS = "id, chat_id, status, stage, found, source, error_code, attempts, next_attempt_at, timings, created_at, updated_at, finished_at";
type JobRow = { id: string; chat_id: string; status: string; stage: string; found: number; source: string | null; error_code: string | null; attempts: number; next_attempt_at: string | null; timings: Record<string, number> | null; created_at: string; updated_at: string; finished_at: string | null };

/** Creates (or returns the existing) search job for an idempotency key. Never runs providers itself. */
export const startLeadSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { chatId?: string | null; message: string; idempotencyKey: string; workspaceId?: string | null }) =>
    z
      .object({
        chatId: z.string().uuid().nullish(),
        message: z.string().trim().min(1).max(2000),
        idempotencyKey: z.string().min(8).max(100),
        workspaceId: z.string().uuid().nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<JobRow> => {
    const { supabase, userId } = context;
    const r = await scoped(context, "create");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const byKey = () => r.applyScope(supabase.from("lead_search_jobs").select(JOB_COLUMNS), r.scope, userId).eq("idempotency_key", data.idempotencyKey).maybeSingle();
    const { data: existing } = await byKey();
    if (existing) return existing as JobRow;

    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "lead_search", "You're searching very quickly. Please wait a moment and try again.");

    // Legacy client workspaces are a Personal-only concept; client accounts never carry one.
    const workspaceId = r.scope.kind === "personal" ? data.workspaceId ?? null : null;
    if (workspaceId) {
      const { data: ws } = await supabase.from("client_workspaces").select("id").eq("id", workspaceId).maybeSingle();
      if (!ws) throw new Error("Workspace not found");
    }
    let chatId = data.chatId ?? null;
    if (chatId) {
      const { data: c } = await r.applyScope(supabase.from("lead_chats").select("id"), r.scope, userId).eq("id", chatId).maybeSingle();
      if (!c) throw new Error("Chat not found");
      // One active search per chat: return it instead of starting a parallel duplicate.
      const { data: active } = await supabase.from("lead_search_jobs").select(JOB_COLUMNS).eq("chat_id", chatId).in("status", ["queued", "running"]).limit(1).maybeSingle();
      if (active) return active as JobRow;
    } else {
      const { data: c, error } = await r.write.from("lead_chats").insert({ ...r.scopedInsertValues(r.scope, userId), title: data.message.slice(0, 60) }).select("id").single();
      if (error || !c) throw new Error("Could not start chat");
      chatId = c.id as string;
    }
    const { data: job, error } = await supabaseAdmin
      .from("lead_search_jobs")
      .insert({ ...r.scopedInsertValues(r.scope, userId), chat_id: chatId!, workspace_id: workspaceId, idempotency_key: data.idempotencyKey, message: data.message })
      .select(JOB_COLUMNS)
      .single();
    if (error || !job) {
      // Lost a race with the same key: return the winner.
      const { data: again } = await byKey();
      if (again) return again as JobRow;
      throw new Error("Could not start search");
    }
    await r.write.from("lead_chat_messages").insert({ chat_id: chatId, user_id: userId, role: "user", content: data.message });
    return job as JobRow;
  });

/** Runs (or resumes) a job. Safe to call repeatedly: claims prevent double work. */
export const runLeadSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "lead_search_run");
    const r = await scoped(context, "create");
    const { runLeadSearchJob } = await import("./lead-search.server");
    return runLeadSearchJob(data.jobId, context.userId, r.scope);
  });

export const getLeadSearchJob = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const r = await scoped(context);
    const { data: job } = await r.applyScope(context.supabase.from("lead_search_jobs").select(JOB_COLUMNS), r.scope, r.userId).eq("id", data.jobId).maybeSingle();
    return (job as JobRow | null) ?? null;
  });

export const getActiveLeadSearch = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { chatId: string }) => z.object({ chatId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const r = await scoped(context);
    const { data: job } = await r.applyScope(context.supabase.from("lead_search_jobs").select(JOB_COLUMNS), r.scope, r.userId).eq("chat_id", data.chatId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    return (job as JobRow | null) ?? null;
  });

export const cancelLeadSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const r = await scoped(context, "edit");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: job } = await r.applyScope(context.supabase.from("lead_search_jobs").select("id"), r.scope, r.userId).eq("id", data.jobId).maybeSingle();
    if (!job) throw new Error("Search not found");
    await r.applyScope(supabaseAdmin
      .from("lead_search_jobs")
      .update({ status: "cancelled", stage: "done", finished_at: new Date().toISOString(), claim_expires_at: null }), r.scope, r.userId)
      .eq("id", data.jobId)
      .in("status", ["queued", "running", "failed"]);
    return { ok: true };
  });

export const revealLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { leadId: string }) => z.object({ leadId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "lead_reveal", "You're revealing contacts very quickly. Please wait a moment and try again.");

    const sc = await scoped(context, "edit");
    const { data: lead } = await sc.applyScope(supabase.from("leads").select("*"), sc.scope, userId).eq("id", data.leadId).maybeSingle();
    if (!lead) throw new Error("Lead not found");
    if (lead.revealed) return { ok: true as const, lead };

    const { UsageError } = await import("./usage.server");
    const { chargeUsage } = await import("./rover-scope.server");
    const { enrichContact, hasBillableContact } = await import("./enrichment.server");
    const { deriveStatus } = await import("./lead-quality");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    type RevealResult = { ok: true; lead: typeof lead } | { ok: false; error: string };
    const now = new Date().toISOString();
    const prov = Array.isArray(lead.provenance) ? (lead.provenance as unknown[]) : [];
    // Natural idempotency key: one charge per lead, ever. Failed attempts are released and may retry.
    const key = `reveal:${lead.id}`;
    try {
      return await chargeUsage<RevealResult>(sc.scope, userId, "lead_reveal", key, lead.id, async () => {
        const { result: r, trail } = await enrichContact(lead);
        if (!r || !hasBillableContact(r)) {
          // No usable contact: record the attempt, keep any sourced person, charge nothing.
          await supabaseAdmin
            .from("leads")
            .update({
              candidate_status: r?.first_name || lead.first_name ? "decision_maker_found" : "contact_unavailable",
              first_name: lead.first_name ?? r?.first_name ?? null,
              last_name: lead.last_name ?? r?.last_name ?? null,
              title: lead.title ?? r?.title ?? null,
              last_checked_at: now,
              provenance: [...prov, ...trail] as never,
              updated_at: now,
            })
            .eq("id", lead.id);
          return { charge: false, value: { ok: false as const, error: "No public contact details could be confirmed for this business. No credit was used." } };
        }
        const merged = {
          revealed: true,
          first_name: r.first_name ?? lead.first_name,
          last_name: r.last_name ?? lead.last_name,
          title: r.title ?? lead.title,
          email: r.email,
          email_status: r.email_status,
          phone: r.phone ?? lead.phone,
          linkedin_url: r.linkedin_url ?? lead.linkedin_url,
          city: r.city ?? lead.city,
          country: r.country ?? lead.country,
          industry: r.industry ?? lead.industry,
          company_name: r.company?.name ?? lead.company_name,
          company_domain: r.company?.domain ?? lead.company_domain,
          company_website: r.company?.website ?? lead.company_website,
          employee_count: r.company?.employees ?? lead.employee_count,
        };
        const { data: updated } = await supabaseAdmin
          .from("leads")
          .update({
            ...merged,
            candidate_status: deriveStatus(merged),
            contact_confidence: r.confidence,
            contact_source_url: r.source_url,
            last_checked_at: now,
            enrich_later: false,
            provenance: [...prov, ...trail] as never,
            updated_at: now,
          })
          .eq("id", lead.id)
          .select()
          .single();
        // Credit is consumed only after a usable contact was stored.
        return { charge: true, value: { ok: true as const, lead: updated ?? lead } };
      });
    } catch (e) {
      if (e instanceof UsageError) return { ok: false as const, error: e.code === "over_limit" ? "NO_LEAD_CREDITS" : e.code === "already_charged" ? "This contact was already revealed." : "This reveal is already in progress." };
      throw e;
    }
  });

export const setEnrichLater = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { leadIds: string[]; value: boolean }) => z.object({ leadIds: z.array(z.string().uuid()).min(1).max(50), value: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    // Ownership/scope is checked through the user's own client before the privileged write.
    const r = await scoped(context, "edit");
    const { data: own } = await r.applyScope(context.supabase.from("leads").select("id"), r.scope, r.userId).in("id", data.leadIds);
    const ids = ((own ?? []) as { id: string }[]).map((l) => l.id);
    if (!ids.length) return { ok: true, count: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await r.applyScope(supabaseAdmin.from("leads").update({ enrich_later: data.value }), r.scope, r.userId).in("id", ids);
    return { ok: true, count: ids.length };
  });

const INDUSTRY_FALLBACK = "Other";

export const leadsToProspects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { leadIds: string[] }) =>
    z.object({ leadIds: z.array(z.string().uuid()).min(1).max(50) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(userId, "lead_import");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await scoped(context, "create");
    const { data: leads } = await r.applyScope(supabase.from("leads").select("*"), r.scope, userId).in("id", data.leadIds);
    const ids: string[] = [];
    for (const l of leads ?? []) {
      if (l.prospect_id) {
        ids.push(l.prospect_id);
        continue;
      }
      const website = l.company_website || (l.company_domain ? `https://${l.company_domain}` : null);
      const contact = [l.first_name, l.last_name].filter(Boolean).join(" ");
      const notes = [
        contact && `Contact: ${contact}${l.title ? ` (${l.title})` : ""}`,
        l.revealed && l.email && `Email: ${l.email}${l.email_status ? ` [${l.email_status}]` : ""}`,
        l.source === "web" ? "Source: Rover lead finder (public web)" : "Source: Rover lead finder (Apollo)",
      ]
        .filter(Boolean)
        .join("\n");
      const { data: p } = await r.write
        .from("prospects")
        .insert((await import("./prospect-taxonomy")).normalizeProspectFields({
          ...r.scopedInsertValues(r.scope, userId),
          business_name: l.company_name || contact || "Unknown business",
          industry: l.industry || INDUSTRY_FALLBACK,
          website,
          linkedin: l.linkedin_url,
          city: l.city,
          country: l.country,
          notes,
        }))
        .select("id")
        .single();
      if (p) {
        ids.push(p.id);
        await r.applyScope(supabaseAdmin.from("leads").update({ prospect_id: p.id }), r.scope, userId).eq("id", l.id);
      }
    }
    return { prospectIds: ids };
  });
