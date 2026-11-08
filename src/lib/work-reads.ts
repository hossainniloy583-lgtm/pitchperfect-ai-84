import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/integrations/supabase/types";
import { escapeLike } from "./work-ui";

export type TaskRow = Tables<"tasks"> & { task_assignees: { user_id: string }[]; subtask_count: number; checklist_done: number; checklist_total: number };
export type TaskPageInput = {
  orgId: string; spaceId: string; listId?: string | undefined; statusId?: string | undefined; parentId?: string | null | undefined;
  assigneeId?: string | undefined; priority?: "urgent" | "high" | "normal" | "low" | undefined; dueFrom?: string | undefined; dueTo?: string | undefined;
  search?: string | undefined; cursor?: { position: number; id: string } | null | undefined; limit: number;
};

function checked<T>(r: { data: T; error: { message: string } | null }) { if (r.error) throw new Error(r.error.message); return r.data; }

/**
 * One page of tasks read through the caller's RLS-scoped client (never the service role).
 * Subtask counts use a second query instead of a tasks→tasks self-embed, whose direction PostgREST cannot resolve.
 */
export async function loadTaskPage(client: SupabaseClient<Database>, data: TaskPageInput) {
  // The inner assignee embed only narrows rows; the plain embed returns every assignee.
  const select = `*,task_assignees(user_id),task_checklist_items(done)${data.assigneeId ? ",assignee_filter:task_assignees!inner(user_id)" : ""}`;
  let query = client.from("tasks").select(select).eq("org_id", data.orgId).eq("space_id", data.spaceId).is("archived_at", null).order("position").order("id").limit(data.limit);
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
  type Raw = Record<string, unknown> & { id: string; position: number; task_assignees: { user_id: string }[]; task_checklist_items: { done: boolean }[] };
  const raw = (checked(await query) ?? []) as unknown as Raw[];
  const subtaskCounts = new Map<string, number>();
  if (raw.length) {
    const children = checked(await client.from("tasks").select("parent_id").in("parent_id", raw.map(r => r.id)).is("archived_at", null)) ?? [];
    for (const child of children) if (child.parent_id) subtaskCounts.set(child.parent_id, (subtaskCounts.get(child.parent_id) ?? 0) + 1);
  }
  const rows = raw.map(({ task_checklist_items, assignee_filter: _f, ...row }) => ({
    ...(row as Omit<Raw, "task_checklist_items">),
    subtask_count: subtaskCounts.get(row.id) ?? 0,
    checklist_done: task_checklist_items.filter(i => i.done).length,
    checklist_total: task_checklist_items.length,
  })) as unknown as TaskRow[];
  const last = rows.at(-1);
  return { rows, nextCursor: rows.length === data.limit && last ? { position: Number(last.position), id: last.id } : null };
}
