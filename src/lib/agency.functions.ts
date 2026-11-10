import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const uuid = z.string().uuid();
const idInput = z.object({ id: uuid });

const TASK_STATUSES = ["todo", "in_progress", "follow_up", "done"];

export const toggleStar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; starred: boolean }) => z.object({ id: uuid, starred: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const { requireFeature } = await import("./entitlements.server");

    await requireFeature(context.supabase, context.userId, "star_prospects");
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, undefined, "edit");
    const { error } = await applyScope(r.write
      .from("prospects")
      .update({ starred: Boolean(data.starred) })
      .eq("id", data.id), r.scope, context.userId);
    if (error) throw new Error("Could not update this prospect.");
    return { ok: true };
  });

export const getAgencyData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireFeature } = await import("./entitlements.server");
    await requireFeature(context.supabase, context.userId, "agency_workflow");
    const [ws, tasks, prospects] = await Promise.all([
      context.supabase.from("client_workspaces").select("*").eq("user_id", context.userId).order("created_at"),
      context.supabase.from("agency_tasks").select("*").eq("user_id", context.userId).order("created_at", { ascending: false }),
      context.supabase
        .from("prospects")
        .select("id, business_name, workspace_id, status, opportunity_score")
        .eq("user_id", context.userId).is("org_id", null)
        .order("business_name"),
    ]);
    return { workspaces: ws.data ?? [], tasks: tasks.data ?? [], prospects: prospects.data ?? [] };
  });

async function agencyGuard(supabase: never, userId: string) {
  const { requireFeature } = await import("./entitlements.server");
  await requireFeature(supabase, userId, "agency_workflow");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const saveWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id?: string; name: string; color?: string; description?: string }) => {
    if (typeof input?.name !== "string" || !input.name.trim()) throw new Error("Give the client a name.");
    return z
      .object({ id: uuid.optional(), name: z.string().max(2000), color: z.string().max(20).optional(), description: z.string().max(20000).optional() })
      .parse(input);
  })
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const admin = await agencyGuard(context.supabase as never, context.userId);

    const row = {
      name: data.name.trim().slice(0, 120),
      color: /^#[0-9a-f]{6}$/i.test(data.color ?? "") ? data.color! : "#102d65",
      description: data.description?.slice(0, 1000) || null,
    };
    if (data.id) await (await import("./agency-move.server")).assertWorkspaceEditable(admin, context.userId, data.id);
    const q = data.id
      ? admin.from("client_workspaces").update(row).eq("id", data.id).eq("user_id", context.userId)
      : admin.from("client_workspaces").insert({ ...row, user_id: context.userId });
    const { error } = await q;
    if (error) throw new Error("Could not save this client.");
    return { ok: true };
  });

export const deleteWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => idInput.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const admin = await agencyGuard(context.supabase as never, context.userId);
    await (await import("./agency-move.server")).assertWorkspaceEditable(admin, context.userId, data.id);
    await admin.from("client_workspaces").delete().eq("id", data.id).eq("user_id", context.userId);
    return { ok: true };
  });

export const assignProspectWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { prospect_id: string; workspace_id: string | null }) =>
    z.object({ prospect_id: uuid, workspace_id: uuid.nullable() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    await agencyGuard(context.supabase as never, context.userId);
    if (data.workspace_id) {
      // A moved client workspace is read-only: nothing new can be added to it.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await (await import("./agency-move.server")).assertWorkspaceEditable(supabaseAdmin, context.userId, data.workspace_id);
    }

    const { error } = await context.supabase
      .from("prospects")
      .update({ workspace_id: data.workspace_id })
      .eq("id", data.prospect_id)
      .eq("user_id", context.userId).is("org_id", null);
    if (error) throw new Error("Could not move this prospect.");
    return { ok: true };
  });

export const saveTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id?: string;
      title?: string;
      status?: string;
      due_date?: string | null;
      assignee?: string | null;
      workspace_id?: string | null;
      prospect_id?: string | null;
      kind?: string;
    }) =>
      z
        .object({
          id: uuid.optional(),
          title: z.string().max(5000).optional(),
          status: z.string().max(40).optional(),
          due_date: z.string().max(40).nullish(),
          assignee: z.string().max(500).nullish(),
          workspace_id: uuid.nullish(),
          prospect_id: uuid.nullish(),
          kind: z.string().max(40).optional(),
        })
        .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const admin = await agencyGuard(context.supabase as never, context.userId);
    const patch: Record<string, unknown> = {};
    if (data.title !== undefined) patch["title"] = data.title.trim().slice(0, 300);
    if (data.status !== undefined) {
      patch["status"] = TASK_STATUSES.includes(data.status) ? data.status : "todo";
      patch["completed_at"] = patch["status"] === "done" ? new Date().toISOString() : null;
    }
    if (data.kind !== undefined) patch["kind"] = ["call", "email", "meeting_prep", "handoff", "other"].includes(data.kind) ? data.kind : "other";
    if (data.due_date !== undefined) patch["due_date"] = data.due_date || null;
    if (data.assignee !== undefined) patch["assignee"] = data.assignee?.slice(0, 80) || null;
    if (data.workspace_id !== undefined) patch["workspace_id"] = data.workspace_id || null;
    if (data.prospect_id !== undefined) patch["prospect_id"] = data.prospect_id || null;
    const { assertWorkspaceEditable } = await import("./agency-move.server");
    if (data.id) {
      const { data: current } = await admin.from("agency_tasks").select("workspace_id").eq("id", data.id).eq("user_id", context.userId).maybeSingle();
      await assertWorkspaceEditable(admin, context.userId, current?.workspace_id);
    }
    await assertWorkspaceEditable(admin, context.userId, data.workspace_id);
    if (data.id) {
      const { error } = await admin.from("agency_tasks").update(patch as never).eq("id", data.id).eq("user_id", context.userId);
      if (error) throw new Error("Could not update this task.");
    } else {
      if (!patch["title"]) throw new Error("Give the task a title.");
      const { error } = await admin.from("agency_tasks").insert({ ...(patch as { title: string }), user_id: context.userId });
      if (error) throw new Error("Could not add this task.");
    }
    return { ok: true };
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => idInput.parse(input))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    const admin = await agencyGuard(context.supabase as never, context.userId);
    const { assertWorkspaceEditable } = await import("./agency-move.server");
    const { data: current } = await admin.from("agency_tasks").select("workspace_id").eq("id", data.id).eq("user_id", context.userId).maybeSingle();
    await assertWorkspaceEditable(admin, context.userId, current?.workspace_id);
    await admin.from("agency_tasks").delete().eq("id", data.id).eq("user_id", context.userId);
    return { ok: true };
  });

export const saveBranding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { brand_color?: string | null; brand_logo_url?: string | null }) =>
    z.object({ brand_color: z.string().max(20).nullish(), brand_logo_url: z.string().max(2000).nullish() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write");
    await agencyGuard(context.supabase as never, context.userId);

    const color = data.brand_color && /^#[0-9a-f]{6}$/i.test(data.brand_color) ? data.brand_color : null;
    let logo = data.brand_logo_url?.trim() || null;
    if (logo && !/^https:\/\/\S+$/i.test(logo)) throw new Error("Logo link must start with https://");
    if (logo) logo = logo.slice(0, 500);
    const { error } = await context.supabase
      .from("profiles")
      .update({ brand_color: color, brand_logo_url: logo })
      .eq("id", context.userId);
    if (error) throw new Error("Could not save your branding.");
    return { ok: true };
  });
