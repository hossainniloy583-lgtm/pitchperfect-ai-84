import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getEntitlement } from "@/lib/entitlements.server";
import { stageChangePatch } from "@/lib/pipeline";
import { scopeInput } from "@/lib/rover-scope";
import { z } from "zod";
import { FULL_COUNTRIES, normalizeCountry, normalizeIndustry, normalizeProspectFields, taxonomySuggestions } from "./prospect-taxonomy";
import { fullReportAnalysisIds } from "./report-access";
import { INDUSTRIES } from "./prospectiq";

// Agency A1: every function takes an optional `scope` ({ orgId, spaceId } of a client account; absent = personal)
// and touches rows only through rover-scope.server (resolveScope → applyScope / scopedInsertValues).
const uuid = z.string().uuid();
const idInput = z.object({ id: uuid, scope: scopeInput });
const field = z.string().max(5000).optional();
const scoped = z.object({ scope: scopeInput });

export const listProspects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scoped.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: rows, error } = await applyScope(r.read.from("prospects").select("*"), r.scope, r.userId).order("created_at", { ascending: false });
    if (error) throw new Error("Could not load your prospects.");
    return (rows ?? []) as import("@/integrations/supabase/types").Database["public"]["Tables"]["prospects"]["Row"][];
  });

export const getProspectTaxonomy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scoped.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: rows, error } = await applyScope(r.read.from("prospects").select("industry,country").limit(5000), r.scope, r.userId);
    if (error) throw new Error("Could not load suggestions.");
    const values = (rows ?? []) as { industry: string; country: string | null }[];
    const accountIndustries = [...new Set(values.map((row) => row.industry).filter(Boolean))];
    const accountCountries = [...new Set(values.map((row) => row.country).filter((value): value is string => Boolean(value)))];
    return {
      industries: taxonomySuggestions(accountIndustries.map((value) => normalizeIndustry(value)), INDUSTRIES),
      countries: taxonomySuggestions(accountCountries.map(normalizeCountry), FULL_COUNTRIES),
    };
  });

export const getProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; scope?: { orgId: string; spaceId: string } | null }) => idInput.parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { supabase, userId } = context;
    const { data: prospect, error } = await applyScope(r.read.from("prospects").select("*").eq("id", data.id), r.scope, userId).maybeSingle();
    if (error || !prospect) throw new Error("Prospect not found.");

    const [analysesRes, outreachRes, notesRes] = await Promise.all([
      applyScope(r.read.from("analyses").select("*").eq("prospect_id", data.id), r.scope, userId).order("created_at", { ascending: false }),
      applyScope(r.read.from("outreach_messages").select("*").eq("prospect_id", data.id), r.scope, userId),
      applyScope(r.read.from("prospect_notes").select("*").eq("prospect_id", data.id), r.scope, userId).order("created_at", { ascending: false }),
    ]);
    type Tables = import("@/integrations/supabase/types").Database["public"]["Tables"];

    // Full report bodies are a paid feature: without the entitlement, return
    // only report metadata (dates, model, fetch status) — never the content.
    const ent = await getEntitlement(supabase, userId);
    const analysisRows = (analysesRes.data ?? []) as Tables["analyses"]["Row"][];
    const fullReportIds = fullReportAnalysisIds(ent.plan, analysisRows);
    const analyses = analysisRows.map((a) =>
      fullReportIds.has(a.id)
        ? a
        : {
            id: a.id,
            prospect_id: a.prospect_id,
            user_id: a.user_id,
            business_summary: a.business_summary,
            executive_summary: a.executive_summary,
            analysis_json: null,
            website_fetched: a.website_fetched,
            model: a.model,
            created_at: a.created_at,
          },
    );

    return {
      prospect: prospect as Tables["prospects"]["Row"],
      analyses,
      outreach: (outreachRes.data ?? []) as Tables["outreach_messages"]["Row"][],
      notes: (notesRes.data ?? []) as Tables["prospect_notes"]["Row"][],
    };
  });

export const createProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      business_name: string;
      industry: string;
      country?: string;
      city?: string;
      website?: string;
      instagram?: string;
      facebook?: string;
      linkedin?: string;
      notes?: string;
      duplicateAction?: "merge" | "create" | undefined;
      scope?: { orgId: string; spaceId: string } | null;
    }) => {
      if (typeof input?.business_name !== "string" || !input.business_name.trim()) throw new Error("Business name is required.");
      if (typeof input?.industry !== "string" || !input.industry.trim()) throw new Error("Industry is required.");
      return z
        .object({ business_name: z.string().max(5000), industry: z.string().max(5000), country: field, city: field, website: field, instagram: field, facebook: field, linkedin: field, notes: z.string().max(20000).optional(), duplicateAction: z.enum(["merge", "create"]).optional(), scope: scopeInput })
        .parse(input);
    },
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write");
    const { resolveScope } = await import("./rover-scope.server");
    const { scope: _input, duplicateAction, ...fields } = data;
    const r = await resolveScope(context, _input, "create");
    const { findDuplicatesInScope } = await import("./prospect-duplicates.server");
    const duplicates = await findDuplicatesInScope(r, fields);
    if (duplicates.length && !duplicateAction) throw new Error("DUPLICATE: Already in this account.");
    if (duplicateAction === "create" && r.scope.kind === "client" && !["owner", "admin", "manager"].includes(r.role ?? "")) throw new Error("Only owners, admins and managers can create a duplicate anyway.");
    const { persistProspect } = await import("./prospect-create.server");
    const created = await persistProspect(r.write as never, context.userId, fields, undefined, r.scope) as import("@/integrations/supabase/types").Database["public"]["Tables"]["prospects"]["Row"];
    if (duplicates.length && duplicateAction === "merge") {
      // The security-definer RPC uses auth.uid() for its final same-scope/role check; keep the caller's JWT.
      const { error } = await r.read.rpc("prospect_merge", { _keep: duplicates[0]!.id, _drop: created.id });
      if (error) throw new Error("The duplicate was created but could not be merged. Open Possible duplicates to finish safely.");
      return { ...created, id: duplicates[0]!.id };
    }
    return created;
  });

export const updateProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { id: string; patch: Record<string, string | null>; scope?: { orgId: string; spaceId: string } | null }) =>
      z.object({ id: uuid, patch: z.record(z.string().max(60), z.string().max(20000).nullable()), scope: scopeInput }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, applyScope, prospectInScope, scopedInsertValues } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");

    const allowed = [
      "business_name",
      "industry",
      "country",
      "city",
      "website",
      "instagram",
      "facebook",
      "linkedin",
      "notes",
      "status",
      "next_action",
      "next_action_due",
      "outcome",
      "outcome_reason",
    ];
    const patch: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(data.patch)) if (allowed.includes(k)) patch[k] = typeof v === "string" ? v.slice(0, 2000) : v;
    Object.assign(patch, normalizeProspectFields(patch));
    if (typeof patch["outcome"] === "string" && patch["outcome"] && !["won", "lost", "no_decision"].includes(patch["outcome"])) throw new Error("Unknown outcome.");
    if (typeof patch["next_action_due"] === "string" && patch["next_action_due"] && Number.isNaN(Date.parse(patch["next_action_due"]))) throw new Error("Invalid due date.");
    const previous = (await prospectInScope(r, data.id, "id,status")) as { id: string; status: string };

    if (typeof patch["status"] === "string") {
      Object.assign(patch, stageChangePatch(previous.status, patch["status"]));
    }
    const { error } = await applyScope(r.write.from("prospects").update(patch as never).eq("id", data.id), r.scope, r.userId);
    if (error) throw new Error("Could not update this prospect.");
    if (typeof patch["status"] === "string" && previous.status !== patch["status"]) {
      await r.write.from("prospect_activities").insert({ ...scopedInsertValues(r.scope, r.userId), prospect_id: data.id, kind: "stage", detail: `Moved to ${patch["status"]}` });
    }
    return { ok: true };
  });

export const deleteProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; scope?: { orgId: string; spaceId: string } | null }) => idInput.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "delete");
    const { error } = await applyScope(r.write.from("prospects").delete().eq("id", data.id), r.scope, r.userId);
    if (error) throw new Error("Could not delete this prospect.");
    return { ok: true };
  });

export const addNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; content: string; scope?: { orgId: string; spaceId: string } | null }) =>
    z.object({ prospect_id: uuid, content: z.string().max(20000), scope: scopeInput }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    if (!data.content.trim()) throw new Error("Note cannot be empty.");
    const { resolveScope, prospectInScope, scopedInsertValues } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "create");
    await prospectInScope(r, data.prospect_id, "id");

    const { data: row, error } = await r.write
      .from("prospect_notes")
      .insert({ ...scopedInsertValues(r.scope, r.userId), prospect_id: data.prospect_id, content: data.content.trim().slice(0, 4000) })
      .select()
      .single();
    if (error) throw new Error("Could not save this note.");
    return row as import("@/integrations/supabase/types").Database["public"]["Tables"]["prospect_notes"]["Row"];
  });

export const deleteNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; scope?: { orgId: string; spaceId: string } | null }) => idInput.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    // Your own note: anyone who can edit; someone else's note on a client: managers and above.
    const r = await resolveScope(context, data.scope, "edit");
    let q = applyScope(r.write.from("prospect_notes").delete().eq("id", data.id), r.scope, r.userId);
    if (r.scope.kind === "client" && !["owner", "admin", "manager"].includes(r.role ?? "")) q = q.eq("user_id", r.userId);
    const { error } = await q;
    if (error) throw new Error("Could not delete this note.");
    return { ok: true };
  });

export const listOutreach = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scoped.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: rows, error } = await applyScope(r.read.from("outreach_messages").select("*, prospects(business_name, industry)"), r.scope, r.userId).order("created_at", { ascending: false });
    if (error) throw new Error("Could not load your outreach.");
    return (rows ?? []) as (import("@/integrations/supabase/types").Database["public"]["Tables"]["outreach_messages"]["Row"] & { prospects: { business_name: string; industry: string } | null })[];
  });
