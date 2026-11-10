import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { IMPORT_FIELDS, dedupeImport, importKey, toCsv, type ImportRow } from "./crm";

const uuid = z.string().uuid();
const opt = (n: number) => z.string().trim().max(n).optional().nullable();

async function ownProspect(ctx: { supabase: any; userId: string }, id: string) {
  const { data } = await ctx.supabase.from("prospects").select("id,business_name").eq("id", id).eq("user_id", ctx.userId).is("org_id", null).maybeSingle();
  if (!data) throw new Error("Prospect not found.");
  return data as { id: string; business_name: string };
}

export const getProspectCrm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string }) => z.object({ prospectId: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    await ownProspect(context, data.prospectId);
    const [contacts, deal] = await Promise.all([
      context.supabase.from("contacts").select("*").eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).order("is_primary", { ascending: false }),
      context.supabase.from("deals").select("*").eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).maybeSingle(),
    ]);
    return { contacts: contacts.data ?? [], deal: deal.data ?? null };
  });

export const saveContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({
    id: uuid.optional(), prospectId: uuid, full_name: z.string().trim().min(1).max(200),
    title: opt(200), email: z.string().trim().email().max(320).optional().nullable().or(z.literal("")),
    phone: opt(40), linkedin_url: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
    is_primary: z.boolean().optional(),
  }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    await ownProspect(context, data.prospectId);
    if (data.linkedin_url && !/linkedin\.com\//i.test(data.linkedin_url)) throw new Error("That is not a LinkedIn profile link.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row = {
      user_id: context.userId, prospect_id: data.prospectId, full_name: data.full_name,
      title: data.title || null, email: data.email || null, phone: data.phone || null,
      linkedin_url: data.linkedin_url || null, is_primary: data.is_primary ?? false,
    };
    if (row.is_primary) await supabaseAdmin.from("contacts").update({ is_primary: false }).eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null);
    const q = data.id
      ? supabaseAdmin.from("contacts").update(row).eq("id", data.id).eq("user_id", context.userId).is("org_id", null)
      : supabaseAdmin.from("contacts").insert({ ...row, source: "manual", verification: "unverified" });
    const { error } = await q;
    if (error) throw new Error("Could not save this contact.");
    return { ok: true };
  });

export const deleteContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => z.object({ id: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("contacts").delete().eq("id", data.id).eq("user_id", context.userId).is("org_id", null);
    return { ok: true };
  });

/** Copies the discovery lead's person onto the prospect so nothing is lost. Unrevealed contact details stay hidden. */
export const syncLeadContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { prospectId: string }) => z.object({ prospectId: uuid }).parse(i))
  .handler(async ({ data, context }) => {
    await ownProspect(context, data.prospectId);
    const { data: lead } = await context.supabase.from("leads")
      .select("id,first_name,last_name,title,email,phone,linkedin_url,revealed,source,candidate_status")
      .eq("prospect_id", data.prospectId).eq("user_id", context.userId).is("org_id", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!lead) return { created: false };
    const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim();
    if (!name) return { created: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("contacts").upsert({
      user_id: context.userId, prospect_id: data.prospectId, lead_id: lead.id, full_name: name, title: lead.title,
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
    outcome: z.enum(["open", "won", "lost", "no_decision"]).optional(), outcome_reason: opt(500),
  }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    await ownProspect(context, data.prospectId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("deals").upsert({
      user_id: context.userId, prospect_id: data.prospectId, title: data.title, value: data.value ?? null,
      currency: (data.currency ?? "USD").toUpperCase(), expected_close: data.expected_close ?? null,
      outcome: data.outcome ?? "open", outcome_reason: data.outcome_reason || null,
    }, { onConflict: "prospect_id" });
    if (error) throw new Error("Could not save the deal.");
    if (data.outcome && data.outcome !== "open") {
      await context.supabase.from("prospects").update({ outcome: data.outcome, outcome_reason: data.outcome_reason || null }).eq("id", data.prospectId).eq("user_id", context.userId).is("org_id", null);
    }
    return { ok: true };
  });

const EXPORT_HEADERS = ["Rover ID", "Business", "Industry", "Website", "City", "Country", "Stage", "Owner", "Next action", "Next action due", "Outcome",
  "Opportunity score", "Contact name", "Contact title", "Contact email", "Contact phone", "Contact LinkedIn", "Deal", "Deal value", "Currency", "Added"];

export const exportPipelineCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireFeature } = await import("./entitlements.server");
    await requireFeature(context.supabase, context.userId, "sheet_export");
    const [p, c, d] = await Promise.all([
      context.supabase.from("prospects").select("*").eq("user_id", context.userId).is("org_id", null).order("created_at"),
      context.supabase.from("contacts").select("*").eq("user_id", context.userId).is("org_id", null).order("is_primary", { ascending: false }),
      context.supabase.from("deals").select("*").eq("user_id", context.userId).is("org_id", null),
    ]);
    const contact = new Map<string, any>();
    for (const x of c.data ?? []) if (!contact.has(x.prospect_id)) contact.set(x.prospect_id, x);
    const deal = new Map((d.data ?? []).map((x) => [x.prospect_id, x]));
    const rows = (p.data ?? []).map((r) => {
      const ct = contact.get(r.id); const dl = deal.get(r.id);
      return [r.id, r.business_name, r.industry, r.website, r.city, r.country, r.status, r.owner_label, r.next_action, r.next_action_due?.slice(0, 10),
        r.outcome, r.opportunity_score, ct?.full_name, ct?.title, ct?.email, ct?.phone, ct?.linkedin_url, dl?.title, dl?.value, dl?.currency, r.created_at.slice(0, 10)];
    });
    return { csv: toCsv(EXPORT_HEADERS, rows), count: rows.length };
  });

const rowSchema = z.object(Object.fromEntries(IMPORT_FIELDS.map((f) => [f, z.string().max(2000).optional()]))).strict();

/** Idempotent: rows match existing prospects by Rover id, then website domain, then name+city; blanks never overwrite data. */
export const importPipelineCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ rows: z.array(rowSchema).max(2000), fileHash: z.string().max(128), dryRun: z.boolean() }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, data.dryRun ? "write" : "lead_import");
    const { rows, duplicates } = dedupeImport(data.rows as ImportRow[]);
    const { data: existing } = await context.supabase.from("prospects").select("id,business_name,website,city").eq("user_id", context.userId).is("org_id", null);
    const byKey = new Map<string, string>();
    for (const e of existing ?? []) {
      byKey.set(importKey({ rover_id: e.id }), e.id);
      byKey.set(importKey({ website: e.website, business_name: e.business_name, city: e.city }), e.id);
    }
    const plan = rows.map((r) => ({ r, id: (r.rover_id && byKey.get(importKey({ rover_id: r.rover_id }))) || byKey.get(importKey({ ...r, rover_id: null })) || null }));
    const summary = { total: data.rows.length, created: plan.filter((x) => !x.id).length, updated: plan.filter((x) => x.id).length, skipped: duplicates, errors: [] as { row: string; message: string }[] };
    if (data.dryRun) return summary;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    summary.created = 0; summary.updated = 0;
    for (const { r, id } of plan) {
      const fields: Record<string, unknown> = {};
      for (const k of ["industry", "website", "city", "country", "status", "next_action", "owner_label"] as const) if (r[k]) fields[k] = r[k];
      if (r.next_action_due) fields["next_action_due"] = new Date(r.next_action_due).toISOString();
      let pid = id;
      if (pid) {
        if (r.status) fields["stage_changed_at"] = new Date().toISOString();
        const { error } = await supabaseAdmin.from("prospects").update(fields as never).eq("id", pid).eq("user_id", context.userId).is("org_id", null);
        if (error) { summary.errors.push({ row: r.business_name!, message: "Could not update" }); continue; }
        summary.updated++;
      } else {
        const { data: ins, error } = await supabaseAdmin.from("prospects")
          .insert({ user_id: context.userId, business_name: r.business_name!.slice(0, 200), industry: r.industry || "Other", ...(fields as object) })
          .select("id").single();
        if (error || !ins) { summary.errors.push({ row: r.business_name!, message: "Could not create" }); continue; }
        pid = ins.id; summary.created++;
        await supabaseAdmin.from("prospect_activities").insert({ user_id: context.userId, prospect_id: pid, kind: "stage", detail: "Imported from CSV" });
      }
      if (r.contact_name) {
        const { data: same } = await supabaseAdmin.from("contacts").select("id").eq("prospect_id", pid).eq("user_id", context.userId).is("org_id", null).ilike("full_name", r.contact_name).maybeSingle();
        const c = { title: r.contact_title, email: r.contact_email, phone: r.contact_phone, linkedin_url: r.contact_linkedin && /linkedin\.com\//i.test(r.contact_linkedin) ? r.contact_linkedin : undefined };
        const clean = Object.fromEntries(Object.entries(c).filter(([, v]) => v));
        if (same) await supabaseAdmin.from("contacts").update(clean as never).eq("id", same.id);
        else await supabaseAdmin.from("contacts").insert({ user_id: context.userId, prospect_id: pid, full_name: r.contact_name, source: "csv_import", verification: "unverified", ...clean });
      }
      if (r.deal_title) {
        const value = r.deal_value ? Number(r.deal_value.replace(/[,\s]/g, "")) : null;
        await supabaseAdmin.from("deals").upsert({ user_id: context.userId, prospect_id: pid, title: r.deal_title, value, currency: (r.deal_currency || "USD").slice(0, 3).toUpperCase() }, { onConflict: "prospect_id" });
      }
    }
    await supabaseAdmin.from("import_runs").insert({ user_id: context.userId, file_hash: data.fileHash, total: summary.total, created: summary.created, updated: summary.updated, skipped: summary.skipped, errors: summary.errors });
    return summary;
  });
