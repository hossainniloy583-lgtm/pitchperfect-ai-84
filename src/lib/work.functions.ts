import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Tables } from "@/integrations/supabase/types";
import { escapeLike } from "./work-ui";
import { cleanWorkText, groupMyWork, validateTaskFile, WORK_LIMITS } from "./work";

const uuid = z.string().uuid();
const scope = z.object({ orgId: uuid, spaceId: uuid });
const task = z.object({ taskId: uuid });
const ids = z.array(uuid).max(200);
const text = (max: number, empty = false) => z.string().transform(v => cleanWorkText(v, max, empty));
const date = z.string().date().nullable();
const fields = z.object({ title: text(300), description: text(20000, true).optional(), listId: uuid, statusId: uuid, parentId: uuid.nullable().optional(), priority: z.enum(["urgent", "high", "normal", "low"]).nullable().optional(), startDate: date.optional(), dueDate: date.optional(), estimateMinutes: z.number().int().nonnegative().nullable().optional(), position: z.number().finite().optional(), prospectId: uuid.nullable().optional(), clientVisible: z.boolean().optional() });
function checked<T>(r: { data: T; error: { message: string } | null }) { if (r.error) throw new Error(r.error.message); return r.data; }
function required<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> { const value = checked(r); if (value == null) throw new Error("Record unavailable."); return value; }

// Each action has a strict input schema; work_command repeats all authorization in SQL.
const createListSchema = scope.extend({ name: text(80), position: z.number().finite().optional() });
export const createList = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof createListSchema>) => createListSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "list_create", _data: data })));
const renameListSchema = z.object({ listId: uuid, name: text(80) });
export const renameList = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof renameListSchema>) => renameListSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "list_rename", _data: data })));
const archiveListSchema = z.object({ listId: uuid });
export const archiveList = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof archiveListSchema>) => archiveListSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "list_archive", _data: data })));
const reorderListsSchema = scope.extend({ ids });
export const reorderLists = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof reorderListsSchema>) => reorderListsSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "list_reorder", _data: data })));
const saveStatusSchema = scope.extend({ statusId: uuid.optional(), name: text(30), color: z.enum(["gray", "blue", "amber", "green", "red", "violet"]), category: z.enum(["todo", "active", "done"]), position: z.number().finite().optional() });
export const saveStatus = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof saveStatusSchema>) => saveStatusSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "status_save", _data: data })));
const reorderStatusesSchema = scope.extend({ ids });
export const reorderStatuses = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof reorderStatusesSchema>) => reorderStatusesSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "status_reorder", _data: data })));
const createTaskSchema = scope.merge(fields);
export const createTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof createTaskSchema>) => createTaskSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "task_create", _data: data })));
const updateTaskSchema = task.merge(fields.partial());
export const updateTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof updateTaskSchema>) => updateTaskSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "task_update", _data: data })));
const moveTaskSchema = task.extend({ listId: uuid, position: z.number().finite(), statusId: uuid.optional() });
export const moveTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof moveTaskSchema>) => moveTaskSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "task_move", _data: data })));
const archiveTaskSchema = task;
export const archiveTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof archiveTaskSchema>) => archiveTaskSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "task_archive", _data: data })));
const setAssigneesSchema = task.extend({ userIds: ids });
export const setAssignees = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof setAssigneesSchema>) => setAssigneesSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "assignees", _data: data })));
const setWatchersSchema = task.extend({ userIds: ids });
export const setWatchers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof setWatchersSchema>) => setWatchersSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "watchers", _data: data })));
const addChecklistItemSchema = task.extend({ text: text(300), position: z.number().finite().optional() });
export const addChecklistItem = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof addChecklistItemSchema>) => addChecklistItemSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "checklist_add", _data: data })));
const toggleChecklistItemSchema = z.object({ itemId: uuid, done: z.boolean() });
export const toggleChecklistItem = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof toggleChecklistItemSchema>) => toggleChecklistItemSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "checklist_toggle", _data: data })));
const removeChecklistItemSchema = z.object({ itemId: uuid });
export const removeChecklistItem = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof removeChecklistItemSchema>) => removeChecklistItemSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "checklist_remove", _data: data })));
const reorderChecklistSchema = task.extend({ ids });
export const reorderChecklist = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof reorderChecklistSchema>) => reorderChecklistSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "checklist_reorder", _data: data })));
const addCommentSchema = task.extend({ body: text(8000), mentions: ids.default([]), internal: z.boolean().default(true) });
export const addComment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof addCommentSchema>) => addCommentSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "comment_add", _data: data })));
const editCommentSchema = z.object({ commentId: uuid, body: text(8000), mentions: ids.default([]) });
export const editComment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof editCommentSchema>) => editCommentSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "comment_edit", _data: data })));
const deleteCommentSchema = z.object({ commentId: uuid });
export const deleteComment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof deleteCommentSchema>) => deleteCommentSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "comment_delete", _data: data })));
const messageToTaskSchema = scope.merge(fields).extend({ messageId: uuid });
export const messageToTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof messageToTaskSchema>) => messageToTaskSchema.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: "message_to_task", _data: data })));

export const getLists = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_lists").select("*").eq("org_id", data.orgId).eq("space_id", data.spaceId).order("position").order("id")));
export const getStatuses = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_statuses").select("*").eq("org_id", data.orgId).eq("space_id", data.spaceId).order("position").order("id")));
const filter = scope.extend({
  listId: uuid.optional(), statusId: uuid.optional(), parentId: uuid.nullable().optional(),
  assigneeId: uuid.optional(), priority: z.enum(["urgent", "high", "normal", "low"]).optional(),
  dueFrom: z.string().date().optional(), dueTo: z.string().date().optional(),
  search: z.string().max(100).optional(),
  cursor: z.object({ position: z.number().finite(), id: uuid }).nullable().optional(),
  limit: z.number().int().min(1).max(100).default(100),
});
export const getTasks = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof filter>) => filter.parse(input))
  .handler(async ({ data, context }) => {
    // RLS-scoped caller client; the inner assignee embed only narrows rows, the plain embed returns every assignee.
    const select = `*,task_assignees(user_id),subtasks:tasks!tasks_parent_id_fkey(count),task_checklist_items(done)${data.assigneeId ? ",assignee_filter:task_assignees!inner(user_id)" : ""}`;
    let query = context.supabase.from("tasks").select(select).eq("org_id", data.orgId).eq("space_id", data.spaceId).is("archived_at", null).order("position").order("id").limit(data.limit);
    if (data.listId) query = query.eq("list_id", data.listId);
    if (data.statusId) query = query.eq("status_id", data.statusId);
    if (data.parentId) query = query.eq("parent_id", data.parentId); else if (data.parentId === null) query = query.is("parent_id", null);
    if (data.assigneeId) query = query.eq("assignee_filter.user_id", data.assigneeId);
    if (data.priority) query = query.eq("priority", data.priority);
    if (data.dueFrom) query = query.gte("due_date", data.dueFrom);
    if (data.dueTo) query = query.lte("due_date", data.dueTo);
    const term = data.search?.trim();
    if (term) query = query.ilike("title", `%${escapeLike(term)}%`);
    if (data.cursor) query = query.or(`position.gt.${data.cursor.position},and(position.eq.${data.cursor.position},id.gt.${data.cursor.id})`);
    type Raw = Record<string, unknown> & { id: string; position: number; task_assignees: { user_id: string }[]; subtasks: { count: number }[]; task_checklist_items: { done: boolean }[] };
    const raw = (checked(await query) ?? []) as unknown as Raw[];
    const rows = raw.map(({ subtasks, task_checklist_items, assignee_filter: _f, ...row }) => ({
      ...(row as Omit<Raw, "subtasks" | "task_checklist_items">),
      subtask_count: subtasks?.[0]?.count ?? 0,
      checklist_done: task_checklist_items.filter(i => i.done).length,
      checklist_total: task_checklist_items.length,
    })) as unknown as TaskRow[];
    const last = rows.at(-1);
    return { rows, nextCursor: rows.length === data.limit && last ? { position: Number(last.position), id: last.id } : null };
  });
export type TaskRow = Tables<"tasks"> & { task_assignees: { user_id: string }[]; subtask_count: number; checklist_done: number; checklist_total: number };
export const listSpacePeople = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => {
    const access = checked(await context.supabase.rpc("workspace_access", { _org: data.orgId, _space: data.spaceId }));
    if (!access) throw new Error("Space access denied.");
    const [members, spaceRows] = await Promise.all([
      context.supabase.from("members").select("user_id,email,role").eq("org_id", data.orgId),
      context.supabase.from("space_members").select("user_id").eq("org_id", data.orgId).eq("space_id", data.spaceId),
    ]);
    const inSpace = new Set((checked(spaceRows) ?? []).map(r => r.user_id));
    // Mirrors work_person_access: owners/admins see every space; everyone else needs a space membership.
    const visible = (checked(members) ?? []).filter(m => ["owner", "admin"].includes(m.role) || inSpace.has(m.user_id));
    const profiles = visible.length
      ? checked(await context.supabase.from("profiles").select("id,full_name").in("id", visible.map(m => m.user_id))) ?? []
      : [];
    return visible.map(m => {
      const profile = profiles.find(p => p.id === m.user_id);
      const emailName = m.email?.split("@")[0]?.trim();
      return {
        id: m.user_id,
        name: profile?.full_name?.trim() || emailName || `Member ${m.user_id.slice(0, 6)}`,
        avatar: null as string | null,
        role: m.role,
        is_guest: m.role === "guest",
      };
    });
  });
export const getTask = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof task>) => task.parse(input))
  .handler(async ({ data, context }) => required(await context.supabase.from("tasks").select("*,task_assignees(*),task_watchers(*),task_checklist_items(*),task_attachments(*),message_task_links(*)").eq("id", data.taskId).single()));
export const getComments = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { taskId: string; offset?: number }) => task.extend({ offset: z.number().int().min(0).default(0) }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_comments").select("*").eq("task_id", data.taskId).order("created_at").order("id").range(data.offset, data.offset + 49)));
export const getTaskActivity = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof task>) => task.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_activity").select("*").eq("task_id", data.taskId).order("created_at", { ascending: false }).limit(100)));
const mine = z.object({ orgId: uuid, spaceId: uuid.optional(), timezone: z.string().refine(v => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "Invalid timezone"), offset: z.number().int().min(0).default(0) });
export const myWork = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof mine>) => mine.parse(input))
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("tasks").select("*,task_assignees!inner(user_id)").eq("org_id", data.orgId).eq("task_assignees.user_id", context.userId).is("archived_at", null).is("completed_at", null).order("due_date").order("id").range(data.offset, data.offset + 199);
    if (data.spaceId) query = query.eq("space_id", data.spaceId);
    const rows = checked(await query) ?? [];
    return { groups: groupMyWork(rows, data.timezone), nextOffset: rows.length === 200 ? data.offset + 200 : null };
  });
export const uploadTaskFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { taskId: string; name: string; mime: string; size: number }) => task.extend({ name: z.string().min(1).max(250), mime: z.string().max(150), size: z.number().int() }).parse(input))
  .handler(async ({ data, context }) => {
    const name = validateTaskFile(data.name, data.mime, data.size);
    const ticket = z.object({ path: z.string() }).parse(checked(await context.supabase.rpc("work_file_command", { _action: "upload", _data: { ...data, name } })));
    const signed = required(await context.supabase.storage.from("workspace-files").createSignedUploadUrl(ticket.path));
    return { path: ticket.path, signedUrl: signed.signedUrl, token: signed.token };
  });
const file = task.extend({ path: z.string().max(400) });
export const attachTaskFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof file>) => file.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_file_command", { _action: "attach", _data: data })));
export const removeTaskFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { fileId: string }) => z.object({ fileId: uuid }).parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_file_command", { _action: "remove", _data: data })));
export const getTaskFileUrl = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: { fileId: string }) => z.object({ fileId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const attachment = required(await context.supabase.from("task_attachments").select("path").eq("id", data.fileId).single());
    const signed = required(await context.supabase.storage.from("workspace-files").createSignedUrl(attachment.path, WORK_LIMITS.signedUrlSeconds, { download: true }));
    return { url: signed.signedUrl, expiresIn: WORK_LIMITS.signedUrlSeconds };
  });