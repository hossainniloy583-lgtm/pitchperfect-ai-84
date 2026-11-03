import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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
function command<S extends z.AnyZodObject>(action: string, schema: S) {
  return createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
    .inputValidator((input: z.input<S>) => schema.parse(input))
    .handler(async ({ data, context }) => checked(await context.supabase.rpc("work_command", { _action: action, _data: data })));
}
export const createList = command("list_create", scope.extend({ name: text(80), position: z.number().finite().optional() }));
export const renameList = command("list_rename", z.object({ listId: uuid, name: text(80) }));
export const archiveList = command("list_archive", z.object({ listId: uuid }));
export const reorderLists = command("list_reorder", scope.extend({ ids }));
export const saveStatus = command("status_save", scope.extend({ statusId: uuid.optional(), name: text(30), color: z.enum(["gray", "blue", "amber", "green", "red", "violet"]), category: z.enum(["todo", "active", "done"]), position: z.number().finite().optional() }));
export const reorderStatuses = command("status_reorder", scope.extend({ ids }));
export const createTask = command("task_create", scope.merge(fields));
export const updateTask = command("task_update", task.merge(fields.partial()));
export const moveTask = command("task_move", task.extend({ listId: uuid, position: z.number().finite(), statusId: uuid.optional() }));
export const archiveTask = command("task_archive", task);
export const setAssignees = command("assignees", task.extend({ userIds: ids }));
export const setWatchers = command("watchers", task.extend({ userIds: ids }));
export const addChecklistItem = command("checklist_add", task.extend({ text: text(300), position: z.number().finite().optional() }));
export const toggleChecklistItem = command("checklist_toggle", z.object({ itemId: uuid, done: z.boolean() }));
export const removeChecklistItem = command("checklist_remove", z.object({ itemId: uuid }));
export const reorderChecklist = command("checklist_reorder", task.extend({ ids }));
export const addComment = command("comment_add", task.extend({ body: text(8000), mentions: ids.default([]), internal: z.boolean().default(true) }));
export const editComment = command("comment_edit", z.object({ commentId: uuid, body: text(8000), mentions: ids.default([]) }));
export const deleteComment = command("comment_delete", z.object({ commentId: uuid }));
export const messageToTask = command("message_to_task", scope.merge(fields).extend({ messageId: uuid }));

export const getLists = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_lists").select("*").eq("org_id", data.orgId).eq("space_id", data.spaceId).order("position").order("id")));
export const getStatuses = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof scope>) => scope.parse(input))
  .handler(async ({ data, context }) => checked(await context.supabase.from("task_statuses").select("*").eq("org_id", data.orgId).eq("space_id", data.spaceId).order("position").order("id")));
const filter = scope.extend({ listId: uuid.optional(), statusId: uuid.optional(), parentId: uuid.nullable().optional(), offset: z.number().int().min(0).max(100000).default(0) });
export const getTasks = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof filter>) => filter.parse(input))
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("tasks").select("*,task_assignees(*)").eq("org_id", data.orgId).eq("space_id", data.spaceId).is("archived_at", null).order("position").order("id").range(data.offset, data.offset + 99);
    if (data.listId) query = query.eq("list_id", data.listId);
    if (data.statusId) query = query.eq("status_id", data.statusId);
    if (data.parentId) query = query.eq("parent_id", data.parentId); else if (data.parentId === null) query = query.is("parent_id", null);
    return checked(await query);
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