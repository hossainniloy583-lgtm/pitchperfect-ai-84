import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";
import { PROSPECT_BULK_KINDS, type BulkJobListItem } from "./prospect-bulk";
import { normalizeTags } from "./prospect-fields";
import { STATUSES } from "./prospectiq";

const ids = z.array(z.string().uuid()).min(1).max(500).refine((value) => new Set(value).size === value.length, "Choose each prospect once.");
const input = z.object({
  prospectIds: ids, kind: z.enum(PROSPECT_BULK_KINDS), scope: scopeInput, requestKey: z.string().uuid(),
  staffIds: z.array(z.string().uuid()).max(20).optional(), tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  status: z.enum(STATUSES).optional(), target: scopeInput,
});

export const startProspectBulkJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => input.parse(value))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write");
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const action = data.kind === "delete" ? "delete" : data.kind === "move" ? "move" : "edit";
    const r = await resolveScope(context, data.scope, action);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const scoped = applyScope(r.read.from("prospects").select("id").in("id", data.prospectIds), r.scope, r.userId);
    const { data: allowed, error } = await scoped;
    if (error || allowed?.length !== data.prospectIds.length) throw new Error("Every prospect must be in this account.");

    const payload: Record<string, unknown> = {};
    if (data.kind === "analyze") {
      const { assertBulkAnalysisCapacity } = await import("./prospect-bulk.server");
      await assertBulkAnalysisCapacity(r.scope, context.userId, data.prospectIds.length);
    } else if (data.kind === "assign") {
      const staff = r.scope.kind === "personal" ? [context.userId] : data.staffIds ?? [];
      if (r.scope.kind === "client" && !staff.length) throw new Error("Choose at least one staff member.");
      if (r.scope.kind === "client") {
        for (const user of staff) {
          const { data: allowedStaff } = await r.read.rpc("work_person_access", { _org: r.scope.orgId, _space: r.scope.spaceId, _user: user, _allow_guest: false });
          if (!allowedStaff) throw new Error("Every assignee must be staff with access to this client.");
        }
      }
      payload["staffIds"] = staff;
    } else if (data.kind === "tag") {
      const tags = normalizeTags(data.tags ?? []);
      if (!tags.length) throw new Error("Choose at least one tag.");
      const { data: allowedTags } = await applyScope(r.read.from("prospect_tags").select("name"), r.scope, r.userId);
      const allowedNames = new Set((allowedTags ?? []).map((tag: { name: string }) => tag.name.toLocaleLowerCase()));
      if (tags.some((tag) => !allowedNames.has(tag.toLocaleLowerCase()))) throw new Error("Choose tags from this account's tag list.");
      payload["tags"] = tags;
    } else if (data.kind === "stage") {
      if (!data.status) throw new Error("Choose a stage.");
      payload["status"] = data.status;
    } else if (data.kind === "move") {
      if (data.target) {
        if (r.scope.kind !== "personal") throw new Error("Move to a client starts from Personal.");
        const target = await resolveScope(context, data.target, "create");
        if (!["owner", "admin", "manager"].includes(target.role ?? "")) throw new Error("Only owners, admins and managers move prospects to a client.");
        payload["target"] = data.target;
      } else {
        if (r.scope.kind !== "client" || !["owner", "admin"].includes(r.role ?? "")) throw new Error("Only owners and admins move prospects back to Personal.");
        payload["target"] = null;
      }
    }

    const values = {
      user_id: context.userId, org_id: r.scope.kind === "client" ? r.scope.orgId : null, space_id: r.scope.kind === "client" ? r.scope.spaceId : null,
      request_key: data.requestKey, kind: data.kind, prospect_ids: data.prospectIds, total: data.prospectIds.length, payload,
    };
    const { data: existing } = await supabaseAdmin.from("prospect_bulk_jobs").select("*").eq("user_id", context.userId).eq("request_key", data.requestKey).maybeSingle();
    if (existing) return existing;
    const { data: job, error: insertError } = await supabaseAdmin.from("prospect_bulk_jobs").insert({ ...values, payload: payload as never }).select("*").single();
    if (insertError || !job) throw new Error("Could not start this bulk job.");
    const { runProspectBulkJob } = await import("./prospect-bulk.server");
    await runProspectBulkJob(job.id);
    return (await supabaseAdmin.from("prospect_bulk_jobs").select("*").eq("id", job.id).single()).data ?? job;
  });

export const listProspectBulkJobs = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ scope: scopeInput }).parse(value))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: jobs, error } = await applyScope(r.read.from("prospect_bulk_jobs").select("id,kind,status,total,processed,succeeded,failed,created_at,finished_at,user_id").order("created_at", { ascending: false }).limit(10), r.scope, r.userId);
    if (error) throw new Error("Could not load bulk jobs.");
    return (jobs ?? []) as BulkJobListItem[];
  });

export const cancelProspectBulkJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ id: z.string().uuid(), scope: scopeInput }).parse(value))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "edit");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let query = supabaseAdmin.from("prospect_bulk_jobs").update({ cancel_requested: true }).eq("id", data.id).eq("user_id", context.userId).in("status", ["queued", "running"]);
    query = r.scope.kind === "client" ? query.eq("org_id", r.scope.orgId).eq("space_id", r.scope.spaceId) : query.is("org_id", null);
    const { error } = await query;
    if (error) throw new Error("Could not cancel this job.");
    return { ok: true };
  });
