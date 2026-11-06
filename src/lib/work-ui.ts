/** Pure task-UI helpers. Nothing here grants permission; the server re-checks every write. */
import { workDateGroup } from "./work";

export type UiStatus = { id: string; name: string; color: string; category: "todo" | "active" | "done"; position: number };
export type UiTask = { id: string; status_id: string; position: number; due_date: string | null; completed_at?: string | null };
export type TaskFilters = { statusId?: string; assigneeId?: string; priority?: "urgent" | "high" | "normal" | "low"; dueFrom?: string; dueTo?: string; search?: string };
export type TaskView = "list" | "board";

export function escapeLike(term: string) { return term.replace(/[\\%_]/g, c => `\\${c}`); }

/** Rows grouped by status in status order; tasks with an unknown status are dropped rather than misfiled. */
export function groupByStatus<T extends UiTask>(rows: readonly T[], statuses: readonly UiStatus[]) {
  const ordered = [...statuses].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  return ordered.map(status => ({
    status,
    tasks: rows.filter(r => r.status_id === status.id).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)),
  }));
}

/** Position for a card dropped at `index` among `siblings` (already excluding the moved card). */
export function positionAt(siblings: readonly { position: number }[], index: number) {
  const before = siblings[index - 1]?.position, after = siblings[index]?.position;
  if (before === undefined && after === undefined) return 1024;
  if (before === undefined) return (after as number) - 1024;
  if (after === undefined) return before + 1024;
  return (before + after) / 2;
}

/** Optimistic move: returns the next rows and a snapshot to restore on failure. */
export function optimisticMove<T extends UiTask>(rows: readonly T[], taskId: string, statusId: string, position: number) {
  const snapshot = rows.map(r => ({ ...r }));
  const next = rows.map(r => (r.id === taskId ? { ...r, status_id: statusId, position } : r));
  return { next, rollback: () => snapshot };
}

const FILTER_KEYS = ["statusId", "assigneeId", "priority", "dueFrom", "dueTo", "search"] as const;
const PRIORITIES = new Set(["urgent", "high", "normal", "low"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function serializeFilters(view: TaskView, filters: TaskFilters, listId?: string) {
  const clean: Record<string, string> = {};
  for (const key of FILTER_KEYS) { const v = filters[key]?.trim(); if (v) clean[key] = v; }
  return JSON.stringify({ v: 1, view, listId, filters: clean });
}

/** Tolerant parse of stored preferences; anything unexpected is discarded. */
export function parseFilters(raw: string | null | undefined): { view: TaskView; listId?: string; filters: TaskFilters } {
  const fallback = { view: "list" as TaskView, filters: {} };
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw) as { view?: unknown; listId?: unknown; filters?: Record<string, unknown> };
    const f = value.filters ?? {};
    const filters: TaskFilters = {};
    if (typeof f["statusId"] === "string" && UUID.test(f["statusId"])) filters.statusId = f["statusId"];
    if (typeof f["assigneeId"] === "string" && UUID.test(f["assigneeId"])) filters.assigneeId = f["assigneeId"];
    if (typeof f["priority"] === "string" && PRIORITIES.has(f["priority"])) filters.priority = f["priority"] as NonNullable<TaskFilters["priority"]>;
    if (typeof f["dueFrom"] === "string" && DATE.test(f["dueFrom"])) filters.dueFrom = f["dueFrom"];
    if (typeof f["dueTo"] === "string" && DATE.test(f["dueTo"])) filters.dueTo = f["dueTo"];
    if (typeof f["search"] === "string") filters.search = f["search"].slice(0, 100);
    const listId = typeof value.listId === "string" && UUID.test(value.listId) ? value.listId : undefined;
    return { view: value.view === "board" ? "board" : "list", ...(listId ? { listId } : {}), filters };
  } catch { return fallback; }
}

export function isOverdue(task: { due_date: string | null; completed_at?: string | null }, timezone: string, now = new Date()) {
  if (!task.due_date || task.completed_at) return false;
  try { return workDateGroup(task.due_date, timezone, now) === "Overdue"; } catch { return false; }
}

export function firstDoneStatus(statuses: readonly UiStatus[]) {
  return [...statuses].sort((a, b) => a.position - b.position).find(s => s.category === "done");
}

/** Mention IDs for "@label" tokens that match people allowed in this space. */
export function mentionIds(body: string, people: readonly { id: string; name: string }[]) {
  return people.filter(p => new RegExp(`(^|\\s)@${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[\\s.,!?])`).test(body)).map(p => p.id);
}

export function userTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}
