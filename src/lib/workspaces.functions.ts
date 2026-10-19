import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { mayInvite, validateInviteSpaces, type WorkspaceRole } from "./workspaces";

const scope = z.object({ orgId: z.string().uuid(), spaceId: z.string().uuid().optional() });
async function limit(userId: string) {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(userId, "write", undefined, true);
}
function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}
async function digest(token: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const listWorkspaceOrgs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [orgs, memberships] = await Promise.all([
      context.supabase.from("orgs").select("*").order("created_at"),
      context.supabase
        .from("members")
        .select("org_id,role,credit_limit_month")
        .eq("user_id", context.userId),
    ]);
    check(orgs.error);
    check(memberships.error);
    return (orgs.data ?? []).map((o) => ({
      ...o,
      role: (memberships.data?.find((m) => m.org_id === o.id)?.role ?? "guest") as WorkspaceRole,
    }));
  });

export const getWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const membership = await db
      .from("members")
      .select("role")
      .eq("org_id", data.orgId)
      .eq("user_id", context.userId)
      .single();
    if (!membership.data) throw new Error("Organization access denied.");
    const spaces = await db.from("spaces").select("*").eq("org_id", data.orgId).order("created_at");
    check(spaces.error);
    const selected = data.spaceId ?? spaces.data?.[0]?.id;
    if (selected && !spaces.data?.some((s) => s.id === selected))
      throw new Error("Space access denied.");
    const [tasks, docs, members, activity, invites] = await Promise.all([
      selected
        ? db
            .from("space_tasks")
            .select("*")
            .eq("org_id", data.orgId)
            .eq("space_id", selected)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      selected
        ? db
            .from("space_docs")
            .select("*")
            .eq("org_id", data.orgId)
            .eq("space_id", selected)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      db.from("members").select("*").eq("org_id", data.orgId).order("created_at"),
      selected
        ? db
            .from("space_activity")
            .select("*")
            .eq("org_id", data.orgId)
            .eq("space_id", selected)
            .order("created_at", { ascending: false })
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
      db
        .from("invites")
        .select("id,email,role,space_ids,expires_at,accepted_at,revoked_at")
        .eq("org_id", data.orgId)
        .is("accepted_at", null)
        .is("revoked_at", null)
        .order("created_at", { ascending: false }),
    ]);
    for (const result of [tasks, docs, members, activity, invites]) check(result.error);
    return {
      role: membership.data.role as WorkspaceRole,
      spaces: spaces.data ?? [],
      selected,
      tasks: tasks.data ?? [],
      docs: docs.data ?? [],
      members: members.data ?? [],
      activity: activity.data ?? [],
      invites: invites.data ?? [],
      emailReady: false,
    };
  });

export const createOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { name: string }) =>
    z.object({ name: z.string().trim().min(1).max(120) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const result = await context.supabase.rpc("create_workspace_org", { _name: data.name });
    check(result.error);
    return { id: result.data };
  });

export const createSpace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { orgId: string; name: string; kind: "team" | "client" | "shared" }) =>
    z
      .object({
        orgId: z.string().uuid(),
        name: z.string().trim().min(1).max(120),
        kind: z.enum(["team", "client", "shared"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const result = await context.supabase.rpc("create_workspace_space", {
      _org: data.orgId,
      _name: data.name,
      _kind: data.kind,
    });
    check(result.error);
    return { id: result.data };
  });

export const saveSpaceTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      orgId: string;
      spaceId: string;
      id?: string;
      title: string;
      status: "todo" | "in_progress" | "done";
      dueDate?: string;
    }) =>
      z
        .object({
          orgId: z.string().uuid(),
          spaceId: z.string().uuid(),
          id: z.string().uuid().optional(),
          title: z.string().trim().min(1).max(300),
          status: z.enum(["todo", "in_progress", "done"]),
          dueDate: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
        })
        .parse(input),
  )
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const row = { title: data.title, status: data.status, due_date: data.dueDate ?? null };
    const result = data.id
      ? await context.supabase
          .from("space_tasks")
          .update(row)
          .eq("org_id", data.orgId)
          .eq("space_id", data.spaceId)
          .eq("id", data.id)
          .select("id")
          .single()
      : await context.supabase
          .from("space_tasks")
          .insert({
            ...row,
            org_id: data.orgId,
            space_id: data.spaceId,
            created_by: context.userId,
          })
          .select("id")
          .single();
    check(result.error);
    return { ok: true };
  });

export const saveSpaceDoc = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { orgId: string; spaceId: string; id?: string; title: string; body: string }) =>
      z
        .object({
          orgId: z.string().uuid(),
          spaceId: z.string().uuid(),
          id: z.string().uuid().optional(),
          title: z.string().trim().min(1).max(200),
          body: z.string().max(50000),
        })
        .parse(input),
  )
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const row = { title: data.title, body: data.body };
    const result = data.id
      ? await context.supabase
          .from("space_docs")
          .update(row)
          .eq("org_id", data.orgId)
          .eq("space_id", data.spaceId)
          .eq("id", data.id)
          .select("id")
          .single()
      : await context.supabase
          .from("space_docs")
          .insert({
            ...row,
            org_id: data.orgId,
            space_id: data.spaceId,
            created_by: context.userId,
          })
          .select("id")
          .single();
    check(result.error);
    return { ok: true };
  });

export const createWorkspaceInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      orgId: string;
      email: string;
      role: "admin" | "manager" | "member" | "guest";
      spaceIds: string[];
    }) =>
      z
        .object({
          orgId: z.string().uuid(),
          email: z.string().trim().email().max(254),
          role: z.enum(["admin", "manager", "member", "guest"]),
          spaceIds: z.array(z.string().uuid()).min(1).max(50),
        })
        .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write", undefined, true);
    const m = await context.supabase
      .from("members")
      .select("role")
      .eq("org_id", data.orgId)
      .eq("user_id", context.userId)
      .single();
    if (!m.data || !mayInvite(m.data.role as WorkspaceRole, data.role))
      throw new Error("You cannot invite this role.");
    const spaces = await context.supabase
      .from("spaces")
      .select("id,kind")
      .eq("org_id", data.orgId)
      .in("id", data.spaceIds);
    check(spaces.error);
    if (spaces.data?.length !== data.spaceIds.length) throw new Error("Space access denied.");
    validateInviteSpaces(data.role, spaces.data);
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const result = await context.supabase.rpc("create_workspace_invite", {
      _org: data.orgId,
      _email: data.email,
      _role: data.role,
      _spaces: data.spaceIds,
      _token: await digest(token),
    });
    check(result.error);
    // Sender domain is not configured. Do not pretend an email was sent.
    return { id: result.data, token, email: data.email, sent: false as const };
  });

export const acceptWorkspaceInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { token: string }) =>
    z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const result = await context.supabase.rpc("accept_workspace_invite", {
      _token: await digest(data.token),
    });
    check(result.error);
    return { orgId: result.data };
  });

export const revokeWorkspaceInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await limit(context.userId);
    const result = await context.supabase.rpc("revoke_workspace_invite", { _id: data.id });
    check(result.error);
    return { ok: true };
  });
