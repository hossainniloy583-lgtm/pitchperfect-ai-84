import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { IMPORT_FIELDS, csvDuplicateAction, dedupeImport, importKey, toCsv, type CsvDuplicateAction, type ImportRow } from "./crm";
import { scopeInput, type ScopeAction, type ScopeInput } from "./rover-scope";
import { normalizeTags, validateCustomValues, type ProspectCustomFieldDefinition } from "./prospect-fields";
import { normalizeProspectFields } from "./prospect-taxonomy";

const uuid = z.string().uuid();
const opt = (n: number) => z.string().trim().max(n).optional().nullable();

/** Agency A1: the prospect in the requested scope (personal or one client account) with the role the action needs. */
async function ownProspect(ctx: { supabase: any; userId: string }, id: string, input?: ScopeInput, action: ScopeAction = "read") {
  const { resolveScope, prospectInScope } = await import("./rover-scope.server");
  const r = await resolveScope(ctx, input, action);
  const p = (await prospectInScope(r, id, "id,business_name")) as { id: string; business_name: string };
  return { ...p, r };
}

export const getProspectCrm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ prospectId: uuid, scope: scopeInput }).parse(i))
  .handler(async ({ data, context }) => {
    const { r } = await ownProspect(context, data.prospectId, data.scope);
    const { applyScope } = await import("./rover-scope.server");
    type T = import("@/integrations/supabase/types").Database["public"]["Tables"];
    const [contacts, deal] = await Promise.all([
      applyScope(r.read.from("contacts").select("*").eq("prospect_id", data.prospectId), r.scope, context.userId).order("is_primary", { ascending: false }),
      applyScope(r.read.from("deals").select("*").eq("prospect_id", data.prospectId), r.scope, context.userId).maybeSingle(),
    ]);
    return { contacts: (contacts.data ?? []) as T["contacts"]["Row"][], deal: (deal.data ?? null) as T["deals"]["Row"] | null };
  });

export const saveContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({
    id: uuid.optional(), prospectId: uuid, full_name: z.string().trim().min(1).max(200),
    title: opt(200), email: z.string().trim().email().max(320).optional().nullable().or(z.literal("")),
    phone: opt(40), linkedin_url: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
    is_primary: z.boolean().optional(), scope: scopeInput,
  }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { r } = await ownProspect(context, data.prospectId, data.scope, data.id ? "edit" : "create");
    const { applyScope, scopedInsertValues } = await import("./rover-scope.server");
    if (data.linkedin_url && !/linkedin\.com\//i.test(data.linkedin_url)) throw new Error("That is not a LinkedIn profile link.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row = {
      ...scopedInsertValues(r.scope, context.userId), prospect_id: data.prospectId, full_name: data.full_name,
      title: data.title || null, email: data.email || null, phone: data.phone || null,
      linkedin_url: data.linkedin_url || null, is_primary: data.is_primary ?? false,
    };
    if (row.is_primary) await applyScope(supabaseAdmin.from("contacts").update({ is_primary: false }).eq("prospect_id", data.prospectId), r.scope, context.userId);
    const { user_id: _creator, ...edit } = row; void _creator;
    const q = data.id
      ? applyScope(supabaseAdmin.from("contacts").update(r.scope.kind === "client" ? edit : row).eq("id", data.id).eq("prospect_id", data.prospectId), r.scope, context.userId)
      : supabaseAdmin.from("contacts").insert({ ...row, source: "manual", verification: "unverified" });
    const { error } = await q;
    if (error) throw new Error("Could not save this contact.");
    return { ok: true };
  });

export const deleteContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ id: uuid, scope: scopeInput }).parse(i))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "delete");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await applyScope(supabaseAdmin.from("contacts").delete().eq("id", data.id), r.scope, context.userId);
    return { ok: true };
  });

/** Copies the discovery lead's person onto the prospect so nothing is lost. Unrevealed contact details stay hidden. */
export const syncLeadContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string; scope?: { orgId: string; spaceId: string } | null }) => z.object({ prospectId: uuid, scope: scopeInput }).parse(i))
  .handler(async ({ data, context }) => {
    const { r } = await ownProspect(context, data.prospectId, data.scope, "create");
    const { scopedInsertValues } = await import("./rover-scope.server");
    // The caller's own personal lead (leads stay personal in A1) is the only source copied from.
    const { data: lead } = await context.supabase.from("leads")
      .select("id,first_name,last_name,title,email,phone,linkedin_url,revealed,source,candidate_status")
      .eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!lead) return { created: false };
    const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim();
    if (!name) return { created: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("contacts").upsert({
      ...scopedInsertValues(r.scope, context.userId), prospect_id: data.prospectId, lead_id: lead.id, full_name: name, title: lead.title,
      email: lead.revealed ? lead.email : null, phone: lead.revealed ? lead.phone : null, linkedin_url: lead.linkedin_url,
      source: lead.source ?? "lead", verification: lead.revealed ? (lead.candidate_status ?? "unverified") : "not_revealed",
    }, { onConflict: "user_id,lead_id", ignoreDuplicates: true });
    if (error) throw new Error("Could not copy the contact.");
    return { created: true };
  });

export const saveDeal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({
    prospectId: uuid, title: z.string().trim().min(1).max(200), value: z.number().nonnegative().max(1e10).nullable().optional(),
    currency: z.string().trim().length(3).optional(), expected_close: z.string().date().nullable().optional(),
    outcome: z.enum(["open", "won", "lost", "no_decision"]).optional(), outcome_reason: opt(500), scope: scopeInput,
  }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { r } = await ownProspect(context, data.prospectId, data.scope, "edit");
    const { applyScope, scopedInsertValues } = await import("./rover-scope.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const existing = (await applyScope(r.read.from("deals").select("user_id").eq("prospect_id", data.prospectId), r.scope, context.userId).maybeSingle()).data as { user_id: string } | null;
    const { error } = await supabaseAdmin.from("deals").upsert({
      ...scopedInsertValues(r.scope, existing?.user_id ?? context.userId), prospect_id: data.prospectId, title: data.title, value: data.value ?? null,
      currency: (data.currency ?? "USD").toUpperCase(), expected_close: data.expected_close ?? null,
      outcome: data.outcome ?? "open", outcome_reason: data.outcome_reason || null,
    }, { onConflict: "prospect_id" });
    if (error) throw new Error("Could not save the deal.");
    if (data.outcome && data.outcome !== "open") {
      await applyScope(r.write.from("prospects").update({ outcome: data.outcome, outcome_reason: data.outcome_reason || null }).eq("id", data.prospectId), r.scope, context.userId);
    }
    return { ok: true };
  });

const EXPORT_HEADERS = ["Rover ID", "Business", "Industry", "Website", "City", "Country", "Stage", "Assignee ID", "Next action", "Next action due", "Outcome",
  "Opportunity score", "Tags", "Custom fields", "Contact name", "Contact title", "Contact email", "Contact phone", "Contact LinkedIn", "Deal", "Deal value", "Currency", "Added"];

export const exportPipelineCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireFeature } = await import("./entitlements.server");
    await requireFeature(context.supabase, context.userId, "sheet_export");
    // Agency A1b: export the current account only (Personal, or the one client the caller can read).
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const sc = await resolveScope(context, undefined, "read");
    const own = <Q,>(q: Q) => applyScope(q, sc.scope, context.userId);
    const [p, c, d] = await Promise.all([
      own(context.supabase.from("prospects").select("*")).order("created_at"),
      own(context.supabase.from("contacts").select("*")).order("is_primary", { ascending: false }),
      own(context.supabase.from("deals").select("*")),
    ]);
    if (p.error || c.error || d.error) throw new Error("Could not export this account.");
    const contact = new Map<string, any>();
    for (const x of c.data ?? []) if (!contact.has(x.prospect_id)) contact.set(x.prospect_id, x);
    const deal = new Map((d.data ?? []).map((x) => [x.prospect_id, x]));
    const rows = (p.data ?? []).map((r) => {
      const ct = contact.get(r.id); const dl = deal.get(r.id);
      return [r.id, r.business_name, r.industry, r.website, r.city, r.country, r.status, r.assignee_id, r.next_action, r.next_action_due?.slice(0, 10),
        r.outcome, r.opportunity_score, (r.tags ?? []).join("|"), JSON.stringify(r.custom_fields ?? {}), ct?.full_name, ct?.title, ct?.email, ct?.phone, ct?.linkedin_url, dl?.title, dl?.value, dl?.currency, r.created_at.slice(0, 10)];
    });
    return { csv: toCsv(EXPORT_HEADERS, rows), count: rows.length };
  });

const rowSchema = z.object(Object.fromEntries(IMPORT_FIELDS.map((f) => [f, z.string().max(2000).optional()]))).strict();

/** Idempotent: rows match existing prospects by Rover id, then website domain, then name+city; blanks never overwrite data. */
export const importPipelineCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({
    rows: z.array(rowSchema).max(2000), fileHash: z.string().max(128), dryRun: z.boolean(),
    decisions: z.record(z.string().max(300), z.enum(["skip", "merge", "create"])).optional(),
  }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, data.dryRun ? "write" : "lead_import");
    const { rows, duplicates } = dedupeImport(data.rows as ImportRow[]);
    // Agency A1b: import into the current account only. Matching sees only that account's prospects, so a Rover id
    // from another account never updates a row there; client writes run on the service client after the role check.
    const { resolveScope, applyScope, scopedInsertValues } = await import("./rover-scope.server");
    const sc = await resolveScope(context, undefined, data.dryRun ? "read" : "create");
    const own = <Q,>(q: Q) => applyScope(q, sc.scope, context.userId);
    const cols = () => scopedInsertValues(sc.scope, context.userId);
    const { data: existing, error: existingError } = await own(context.supabase.from("prospects").select("id,business_name,website,city"));
    if (existingError) throw new Error("Could not read this account.");
    const byKey = new Map<string, string>();
    for (const e of existing ?? []) {
      byKey.set(importKey({ rover_id: e.id }), e.id);
      byKey.set(importKey({ website: e.website, business_name: e.business_name, city: e.city }), e.id);
    }
    const plan = rows.map((r) => {
      const idMatch = r.rover_id ? byKey.get(importKey({ rover_id: r.rover_id })) : undefined;
      const key = importKey({ ...r, rover_id: null });
      const id = idMatch || byKey.get(key) || null;
      return { r, id, key, duplicate: Boolean(id && !idMatch), existingName: (existing ?? []).find((e) => e.id === id)?.business_name ?? "" };
    });
    const summary = {
      total: data.rows.length, created: plan.filter((x) => !x.id).length, updated: plan.filter((x) => x.id).length,
      skipped: duplicates, errors: [] as { row: string; message: string }[],
      matches: plan.filter((x) => x.duplicate).map((x) => ({ key: x.key, row: x.r.business_name!, existingId: x.id!, existingName: x.existingName })),
      canCreateAnyway: sc.scope.kind === "personal" || ["owner", "admin", "manager"].includes(sc.role ?? ""),
    };
    if (data.dryRun) return summary;
    const decisions = (data.decisions ?? {}) as Record<string, CsvDuplicateAction>;
    if (!summary.canCreateAnyway && Object.values(decisions).includes("create")) throw new Error("Only owners, admins and managers can create a separate client duplicate.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [tagRows, definitionRows] = await Promise.all([
      own(context.supabase.from("prospect_tags").select("name")),
      own(context.supabase.from("prospect_custom_field_definitions").select("*")),
    ]);
    const allowedTags = new Set((tagRows.data ?? []).map((tag) => tag.name.toLocaleLowerCase()));
    const definitions = (definitionRows.data ?? []) as unknown as ProspectCustomFieldDefinition[];
    summary.created = 0; summary.updated = 0;
    for (const item of plan) {
      const { r } = item;
      const action = item.duplicate ? csvDuplicateAction(decisions, item.key) : "merge";
      if (action === "skip") { summary.skipped++; continue; }
      let id = action === "create" ? null : item.id;
      const fields: Record<string, unknown> = {};
      for (const k of ["industry", "website", "city", "country", "status", "next_action"] as const) if (r[k]) fields[k] = r[k];
      Object.assign(fields, normalizeProspectFields(fields));
      try {
        if (r.tags) {
          const tags = normalizeTags(r.tags.split("|"));
          if (tags.some((tag) => !allowedTags.has(tag.toLocaleLowerCase()))) throw new Error("Unknown tag");
          fields["tags"] = tags;
        }
        if (r.custom_fields) fields["custom_fields"] = validateCustomValues(JSON.parse(r.custom_fields) as Record<string, unknown>, definitions);
      } catch {
        summary.errors.push({ row: r.business_name!, message: "Invalid tags or custom fields" }); continue;
      }
      if (r.next_action_due) fields["next_action_due"] = new Date(r.next_action_due).toISOString();
      let pid = id;
      if (pid) {
        if (r.status) fields["stage_changed_at"] = new Date().toISOString();
        const { error } = await own(supabaseAdmin.from("prospects").update(fields as never).eq("id", pid));
        if (error) { summary.errors.push({ row: r.business_name!, message: "Could not update" }); continue; }
        summary.updated++;
      } else {
        const { data: ins, error } = await supabaseAdmin.from("prospects")
          .insert({ ...cols(), business_name: r.business_name!.slice(0, 200), industry: r.industry || "Other", ...(fields as object) })
          .select("id").single();
        if (error || !ins) { summary.errors.push({ row: r.business_name!, message: "Could not create" }); continue; }
        pid = ins.id; summary.created++;
        await supabaseAdmin.from("prospect_activities").insert({ ...cols(), prospect_id: pid, kind: "stage", detail: "Imported from CSV" });
      }
      if (r.owner_label) {
        await supabaseAdmin.from("prospect_notes").insert({ ...cols(), prospect_id: pid, content: `Previous owner: ${r.owner_label.slice(0, 200)}` });
      }
      if (r.contact_name) {
        const { data: same } = await own(supabaseAdmin.from("contacts").select("id").eq("prospect_id", pid)).ilike("full_name", r.contact_name).limit(1).maybeSingle();
        const c = { title: r.contact_title, email: r.contact_email, phone: r.contact_phone, linkedin_url: r.contact_linkedin && /linkedin\.com\//i.test(r.contact_linkedin) ? r.contact_linkedin : undefined };
        const clean = Object.fromEntries(Object.entries(c).filter(([, v]) => v));
        if (same) await supabaseAdmin.from("contacts").update(clean as never).eq("id", same.id);
        else await supabaseAdmin.from("contacts").insert({ ...cols(), prospect_id: pid, full_name: r.contact_name, source: "csv_import", verification: "unverified", ...clean });
      }
      if (r.deal_title) {
        const value = r.deal_value ? Number(r.deal_value.replace(/[,\s]/g, "")) : null;
        const deal = { title: r.deal_title, value, currency: (r.deal_currency || "USD").slice(0, 3).toUpperCase() };
        const { data: hasDeal } = await own(supabaseAdmin.from("deals").select("id").eq("prospect_id", pid)).maybeSingle();
        // An existing deal keeps its creator; only new deals take the importer's scope columns.
        if (hasDeal) await supabaseAdmin.from("deals").update(deal).eq("id", hasDeal.id);
        else await supabaseAdmin.from("deals").insert({ ...cols(), prospect_id: pid, ...deal });
      }
    }
    await supabaseAdmin.from("import_runs").insert({ ...cols(), file_hash: data.fileHash, total: summary.total, created: summary.created, updated: summary.updated, skipped: summary.skipped, errors: summary.errors });
    return summary;
  });
