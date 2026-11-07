/** Pure task-UI helpers. Nothing here grants permission; the server re-checks every write. */
import { workDateGroup } from "./work";

export type UiStatus = { id: string; name: string; color: string; category: "todo" | "active" | "done"; position: number };
export type UiTask = { id: string; status_id: string; position: number; due_date: string | null; completed_at?: string | null };
export type TaskFilters = { statusId?: string; assigneeId?: string; priority?: "urgent" | "high" | "normal" | "low"; dueFrom?: string; dueTo?: string; search?: string };
export type TaskView = "list" | "board" | "calendar";
export type CalendarMode = "month" | "week";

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
    const view: TaskView = value.view === "board" || value.view === "calendar" ? value.view : "list";
    return { view, ...(listId ? { listId } : {}), filters };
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

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
function utcDate(value: string) {
  const match = DATE_ONLY.exec(value);
  if (!match) throw new Error("Invalid calendar date");
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
function isoDate(value: number) { return new Date(value).toISOString().slice(0, 10); }

/** The user's calendar day, rather than the browser or server's UTC day. */
export function todayInTimezone(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Monday-first visible dates: seven for a week and a stable six-week month grid. */
export function calendarViewDates(anchor: string, mode: CalendarMode) {
  const anchorTime = utcDate(anchor);
  const day = new Date(anchorTime).getUTCDay();
  const mondayOffset = (day + 6) % 7;
  let start: number;
  let count: number;
  if (mode === "week") { start = anchorTime - mondayOffset * 86400000; count = 7; }
  else {
    const monthStart = Date.UTC(new Date(anchorTime).getUTCFullYear(), new Date(anchorTime).getUTCMonth(), 1);
    start = monthStart - ((new Date(monthStart).getUTCDay() + 6) % 7) * 86400000;
    count = 42;
  }
  return Array.from({ length: count }, (_, index) => isoDate(start + index * 86400000));
}

export type CalendarTask = { id: string; start_date: string | null; due_date: string | null };
/** A due-only task appears once; a valid start→due range appears on every included day. */
export function bucketCalendarTasks<T extends CalendarTask>(rows: readonly T[], days: readonly string[]) {
  const byDate = Object.fromEntries(days.map(day => [day, [] as T[]]));
  const noDate: T[] = [];
  for (const row of rows) {
    if (!row.due_date) { noDate.push(row); continue; }
    const spanning = row.start_date && row.start_date <= row.due_date;
    for (const day of days) {
      if (day === row.due_date || (spanning && day >= (row.start_date as string) && day <= row.due_date)) byDate[day]?.push(row);
    }
  }
  return { byDate, noDate };
}

export function shiftCalendarAnchor(anchor: string, mode: CalendarMode, amount: number) {
  const time = utcDate(anchor);
  const date = new Date(time);
  if (mode === "week") date.setUTCDate(date.getUTCDate() + amount * 7);
  else date.setUTCMonth(date.getUTCMonth() + amount);
  return isoDate(date.getTime());
}

export function optimisticDueDate<T extends { id: string; due_date: string | null }>(rows: readonly T[], taskId: string, dueDate: string) {
  const snapshot = rows.map(row => ({ ...row }));
  return { next: rows.map(row => row.id === taskId ? { ...row, due_date: dueDate } : row), rollback: () => snapshot };
}

/** Database rules remain authoritative; this gives managers feedback before any writes. */
export function statusMinimumIssue(statuses: readonly Pick<UiStatus, "category">[]) {
  if (!statuses.some(status => status.category === "todo")) return "Keep at least one To do status.";
  if (!statuses.some(status => status.category === "done")) return "Keep at least one Done status.";
  return null;
}
