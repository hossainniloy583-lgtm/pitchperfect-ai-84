import type { Scope } from "./rover-scope";
import { bulkBatchSize, bulkJobStatus, type ProspectBulkKind } from "./prospect-bulk";

export type BulkJob = {
  id: string; user_id: string; org_id: string | null; space_id: string | null; kind: ProspectBulkKind;
  status: "queued" | "running" | "completed" | "failed" | "cancelled"; prospect_ids: string[];
  payload: Record<string, unknown>; total: number; processed: number; succeeded: number; failed: number;
  cancel_requested: boolean; summary: Record<string, unknown>; claim_expires_at: string | null;
};

const scopeOf = (job: BulkJob): Scope => job.org_id && job.space_id ? { kind: "client", orgId: job.org_id, spaceId: job.space_id } : { kind: "personal" };

async function checkAnalysisCapacity(scope: Scope, userId: string, total: number) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { ensureUsage, currentPeriod } = await import("./usage.server");
  let ownerId = userId;
  if (scope.kind === "client") {
    const { data: org } = await supabaseAdmin.from("orgs").select("created_by").eq("id", scope.orgId).single();
    if (!org?.created_by) throw new Error("This agency's analysis allowance is unavailable.");
    ownerId = org.created_by;
  }
  const usage = await ensureUsage(ownerId);
  const poolRemaining = Math.max(0, (usage.analysis_limit ?? 0) - (usage.analyses_used ?? 0));
  if (total > poolRemaining) throw new Error(`Need ${total} analysis credits; ${poolRemaining} remaining.`);
  if (scope.kind === "personal") return;
  const [{ data: allowance }, { data: ledger }] = await Promise.all([
    supabaseAdmin.from("client_allowances").select("monthly_limit").eq("org_id", scope.orgId).eq("space_id", scope.spaceId).eq("kind", "analysis").maybeSingle(),
    supabaseAdmin.from("usage_ledger").select("quantity").eq("org_id", scope.orgId).eq("space_id", scope.spaceId).eq("kind", "analysis").eq("billing_period", currentPeriod()).in("status", ["succeeded", "pending"]),
  ]);
  if (allowance?.monthly_limit != null) {
    const used = (ledger ?? []).reduce((sum, row) => sum + row.quantity, 0);
    const remaining = Math.max(0, allowance.monthly_limit - used);
    if (total > remaining) throw new Error(`This client has ${remaining} analysis credits remaining; ${total} requested.`);
  }
}

export async function assertBulkAnalysisCapacity(scope: Scope, userId: string, total: number) {
  await checkAnalysisCapacity(scope, userId, total);
}

async function claim(jobId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: job } = await supabaseAdmin.from("prospect_bulk_jobs").select("*").eq("id", jobId).maybeSingle();
  if (!job || !["queued", "running"].includes(job.status)) return null;
  if (job.cancel_requested) {
    await supabaseAdmin.from("prospect_bulk_jobs").update({ status: "cancelled", claim_expires_at: null, finished_at: new Date().toISOString() }).eq("id", jobId);
    return null;
  }
  if (job.status === "running" && job.claim_expires_at && Date.parse(job.claim_expires_at) > Date.now()) return null;
  let update = supabaseAdmin.from("prospect_bulk_jobs").update({ status: "running", claim_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), updated_at: new Date().toISOString() }).eq("id", jobId).eq("status", job.status);
  update = job.claim_expires_at ? update.eq("claim_expires_at", job.claim_expires_at) : update.is("claim_expires_at", null);
  const { data } = await update.select("*").maybeSingle();
  return (data ?? null) as BulkJob | null;
}

/** Processes a bounded batch. Every item is idempotent and charged through the existing analysis seam. */
export async function runProspectBulkJob(jobId: string) {
  const job = await claim(jobId);
  if (!job) return { state: "busy" as const };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { creatorStillOnClient } = await import("./rover-scope.server");
  const scope = scopeOf(job);
  if (!await creatorStillOnClient(scope, job.user_id)) {
    await supabaseAdmin.from("prospect_bulk_jobs").update({ status: "failed", summary: { error_code: "scope_revoked" }, claim_expires_at: null, finished_at: new Date().toISOString() }).eq("id", job.id);
    return { state: "failed" as const };
  }
  let processed = job.processed, succeeded = job.succeeded, failed = job.failed;
  const errorCodes: Record<string, number> = {};
  const batch = job.prospect_ids.slice(processed, processed + bulkBatchSize(job.kind));
  for (const prospectId of batch) {
    const { data: current } = await supabaseAdmin.from("prospect_bulk_jobs").select("cancel_requested").eq("id", job.id).single();
    if (current?.cancel_requested) break;
    try {
      const base = supabaseAdmin.from("prospects").select("id,status,tags,assignee_id,user_id").eq("id", prospectId);
      const scopedRead = scope.kind === "client" ? base.eq("org_id", scope.orgId).eq("space_id", scope.spaceId) : base.eq("user_id", job.user_id).is("org_id", null);
      const { data: prospect } = await scopedRead.maybeSingle();
      if (!prospect && job.kind !== "delete") throw new Error("not_in_scope");
      if (job.kind === "analyze") {
        const { runProspectAnalysis } = await import("./analysis-run.server");
        await runProspectAnalysis({ prospect_id: prospectId, request_id: `bulk:${job.id}:${prospectId}`, scope: scope.kind === "client" ? { orgId: scope.orgId, spaceId: scope.spaceId } : null }, {
          supabase: supabaseAdmin, userId: job.user_id, background: true,
          resolvedScope: { scope, role: null, userId: job.user_id, read: supabaseAdmin, write: supabaseAdmin },
        });
      } else if (job.kind === "assign") {
        const staff = (job.payload["staffIds"] as string[] | undefined) ?? [];
        const assignee = scope.kind === "personal" ? job.user_id : staff[processed % staff.length] ?? null;
        if (prospect!.assignee_id !== assignee) {
          const { error } = await supabaseAdmin.from("prospects").update({ assignee_id: assignee }).eq("id", prospectId);
          if (error) throw new Error("assign_failed");
          await supabaseAdmin.from("prospect_activities").insert({ user_id: job.user_id, org_id: job.org_id, space_id: job.space_id, prospect_id: prospectId, kind: "assignment", detail: "Assignee updated" });
          if (assignee && scope.kind === "client") await supabaseAdmin.rpc("inbox_notify", { _org: scope.orgId, _user: assignee, _kind: "prospect_assigned", _type: "prospect", _subject: prospectId, _actor: job.user_id, _space: scope.spaceId, _key: `prospect-assigned:${prospectId}:${assignee}` });
        }
      } else if (job.kind === "tag") {
        const additions = (job.payload["tags"] as string[] | undefined) ?? [];
        const tags = [...new Set([...(prospect!.tags ?? []), ...additions])];
        const { error } = await supabaseAdmin.from("prospects").update({ tags }).eq("id", prospectId);
        if (error) throw new Error("tag_failed");
      } else if (job.kind === "stage") {
        const status = String(job.payload["status"]);
        if (prospect!.status !== status) {
          const { stageChangePatch } = await import("./pipeline");
          const { error } = await supabaseAdmin.from("prospects").update({ status, ...stageChangePatch(prospect!.status, status) }).eq("id", prospectId);
          if (error) throw new Error("stage_failed");
          await supabaseAdmin.from("prospect_activities").insert({ user_id: job.user_id, org_id: job.org_id, space_id: job.space_id, prospect_id: prospectId, kind: "stage", detail: `Moved to ${status}` });
        }
      } else if (job.kind === "move") {
        const target = job.payload["target"] as { orgId: string; spaceId: string } | null;
        const { error } = target
          ? await supabaseAdmin.rpc("prospect_bulk_move_client", { _actor: job.user_id, _id: prospectId, _org: target.orgId, _space: target.spaceId })
          : await supabaseAdmin.rpc("prospect_bulk_move_personal", { _actor: job.user_id, _id: prospectId });
        if (error) throw new Error("move_failed");
      } else {
        const query = supabaseAdmin.from("prospects").delete().eq("id", prospectId);
        const { error } = await (scope.kind === "client" ? query.eq("org_id", scope.orgId).eq("space_id", scope.spaceId) : query.eq("user_id", job.user_id).is("org_id", null));
        if (error) throw new Error("delete_failed");
      }
      succeeded++;
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : "failed";
      const code = message.includes("NO_CREDITS") ? "no_credits" : message.includes("ALREADY_RUN") ? "already_analyzed" : message.slice(0, 40).replace(/[^a-z_]/gi, "") || "failed";
      errorCodes[code] = (errorCodes[code] ?? 0) + 1;
      if (code === "already_analyzed") { failed--; succeeded++; }
    }
    processed++;
    await supabaseAdmin.from("prospect_bulk_jobs").update({ processed, succeeded, failed, updated_at: new Date().toISOString() }).eq("id", job.id);
  }
  const { data: latest } = await supabaseAdmin.from("prospect_bulk_jobs").select("cancel_requested").eq("id", job.id).single();
  const status = bulkJobStatus({ processed, total: job.total, failed, cancelRequested: Boolean(latest?.cancel_requested) });
  await supabaseAdmin.from("prospect_bulk_jobs").update({
    status, processed, succeeded, failed, summary: { succeeded, failed, error_codes: errorCodes }, claim_expires_at: null,
    finished_at: ["completed", "failed", "cancelled"].includes(status) ? new Date().toISOString() : null,
  }).eq("id", job.id);
  return { state: status, processed };
}

export async function runDueProspectBulkJobs() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const now = new Date().toISOString();
  const { data } = await supabaseAdmin.from("prospect_bulk_jobs").select("id").in("status", ["queued", "running"]).eq("cancel_requested", false).or(`status.eq.queued,claim_expires_at.lt.${now},claim_expires_at.is.null`).order("created_at").limit(3);
  const results = [];
  for (const row of data ?? []) results.push(await runProspectBulkJob(row.id));
  return results;
}
