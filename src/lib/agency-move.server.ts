import { IMPORT_LIST_NAME, mapAgencyStatus } from "./connect";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type UserDb = { from: (table: string) => any };
const MOVE_ROLES = ["owner", "admin", "manager"];

/** A moved Agency client workspace (and its tasks) is read-only. */
export async function assertWorkspaceEditable(admin: Admin, userId: string, workspaceId: string | null | undefined) {
  if (!workspaceId) return;
  const { data } = await admin.from("client_workspaces").select("moved_at").eq("id", workspaceId).eq("user_id", userId).maybeSingle();
  if (data?.moved_at) throw new Error("This client workspace moved to the shared Workspace and is now read-only.");
}

/**
 * User-initiated and idempotent: reuses the space it created before (or a same-named client space),
 * copies only the caller's own agency_tasks once each (legacy_agency_task_id is unique), never invites anyone.
 */
export async function moveClientWorkspace(userDb: UserDb, userId: string, workspaceId: string, orgId: string, admin: Admin, targetSpaceId?: string | null) {
  const { data: ws } = await userDb.from("client_workspaces").select("id,user_id,name,moved_org_id,moved_space_id").eq("id", workspaceId).eq("user_id", userId).maybeSingle();
  if (!ws) throw new Error("Client workspace not found.");
  const { data: member } = await userDb.from("members").select("role").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (!member || !MOVE_ROLES.includes(member.role)) throw new Error("You need to be a manager, admin or owner in that organization.");
  if (ws.moved_org_id && ws.moved_org_id !== orgId) {
    const { data: prior } = await admin.from("spaces").select("id").eq("id", ws.moved_space_id ?? "").eq("org_id", ws.moved_org_id).maybeSingle();
    if (prior) throw new Error("This client workspace already moved to another organization.");
  }

  const name = String(ws.name).trim().slice(0, 80) || "Client";
  let spaceId: string | null = null;
  if (targetSpaceId) {
    // Agency A1: an explicitly chosen client space must already be visible to the caller (RLS) and be a client account.
    spaceId = (await userDb.from("spaces").select("id").eq("id", targetSpaceId).eq("org_id", orgId).eq("kind", "client").maybeSingle()).data?.id ?? null;
    if (!spaceId) throw new Error("Choose a client account you can access.");
  }
  if (!spaceId && ws.moved_space_id && ws.moved_org_id === orgId) spaceId = (await admin.from("spaces").select("id").eq("id", ws.moved_space_id).eq("org_id", orgId).maybeSingle()).data?.id ?? null;
  // Reuse only a client space the caller can already see (RLS), so a move never grants access to a space they lacked.
  if (!spaceId) spaceId = (await userDb.from("spaces").select("id").eq("org_id", orgId).eq("kind", "client").ilike("name", name.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle()).data?.id ?? null;
  if (!spaceId) {
    const { data: created, error } = await admin.from("spaces").insert({ org_id: orgId, name, kind: "client" }).select("id").single();
    if (error || !created) throw new Error("Could not create the client space.");
    spaceId = created.id;
    await admin.from("space_activity").insert({ org_id: orgId, space_id: spaceId, actor_id: userId, detail: "Space created from an Agency client workspace" });
  }
  const { data: membership } = await admin.from("space_members").select("user_id").eq("space_id", spaceId).eq("user_id", userId).maybeSingle();
  if (!membership) await admin.from("space_members").insert({ org_id: orgId, space_id: spaceId, user_id: userId });

  await admin.rpc("work_init_space", { _space: spaceId });
  let listId = (await admin.from("task_lists").select("id").eq("space_id", spaceId).eq("name", IMPORT_LIST_NAME).is("archived_at", null).limit(1).maybeSingle()).data?.id as string | undefined;
  if (!listId) {
    const { data: list, error } = await admin.from("task_lists").insert({ org_id: orgId, space_id: spaceId, name: IMPORT_LIST_NAME, created_by: userId, position: 1000 }).select("id").single();
    if (error || !list) throw new Error("Could not create the Imported list.");
    listId = list.id;
  }
  const { data: statuses } = await admin.from("task_statuses").select("id,category,position").eq("space_id", spaceId).order("position");
  const statusFor = (category: string) => (statuses ?? []).find(s => s.category === category)?.id ?? (statuses ?? [])[0]?.id;

  // Read through the caller's own RLS client and filter by owner: nothing that isn't theirs is copied.
  const { data: tasks, error: readError } = await userDb.from("agency_tasks").select("id,user_id,title,status,due_date,created_at").eq("user_id", userId).eq("workspace_id", ws.id).order("created_at").limit(1000);
  if (readError) throw new Error("Could not read the old tasks.");
  const own = (tasks ?? []).filter((t: { user_id: string }) => t.user_id === userId);
  const { data: existing } = own.length ? await admin.from("tasks").select("legacy_agency_task_id").in("legacy_agency_task_id", own.map((t: { id: string }) => t.id)) : { data: [] };
  const done = new Set((existing ?? []).map(t => t.legacy_agency_task_id));
  const rows = own.filter((t: { id: string }) => !done.has(t.id)).map((t: { id: string; title: string; status: string; due_date: string | null; created_at: string }, i: number) => ({
    org_id: orgId, space_id: spaceId as string, list_id: listId as string, title: String(t.title).trim().slice(0, 300) || "Untitled task", status_id: statusFor(mapAgencyStatus(t.status)) ?? null,
    due_date: t.due_date, created_by: userId, created_at: t.created_at, legacy_agency_task_id: t.id, position: done.size + i + 1,
  }));
  let created = 0;
  if (rows.length) {
    const { error } = await admin.from("tasks").insert(rows);
    if (!error) created = rows.length;
    else if (/duplicate|unique/i.test(error.message)) {
      for (const row of rows) { const { error: one } = await admin.from("tasks").insert(row); if (!one) created++; }
    } else throw new Error("Could not copy the tasks.");
  }
  await admin.from("client_workspaces").update({ moved_org_id: orgId, moved_space_id: spaceId, moved_at: new Date().toISOString() }).eq("id", ws.id).eq("user_id", userId);
  return { orgId, spaceId, created, skipped: own.length - rows.length };
}
