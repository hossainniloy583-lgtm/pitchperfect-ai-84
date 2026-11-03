/** Client-safe helpers. Authorization remains in the database. */
import { CHAT_LIMITS, validateFile, type ChatRole } from "./chat";

export const WORK_LIMITS = { writes: 60, comments: 20, uploads: 30, fileBytes: CHAT_LIMITS.fileBytes, signedUrlSeconds: 600 } as const;
export const WORK_GROUPS = ["Overdue", "Today", "This week", "Later", "No date"] as const;
export type WorkGroup = typeof WORK_GROUPS[number];
export type StatusCategory = "todo" | "active" | "done";
export function validateStatusMinimum(statuses: readonly { category: StatusCategory }[]) {
  if (!statuses.some(s => s.category === "todo") || !statuses.some(s => s.category === "done")) throw new Error("At least one todo and done status required.");
  return statuses;
}
export function cleanWorkText(text: string, max: number, allowEmpty = false) {
  const clean = text.replace(/<[^>]*>/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "").trim();
  if ((!allowEmpty && !clean) || clean.length > max) throw new Error(`Text must contain ${allowEmpty ? 0 : 1}–${max} characters.`);
  return clean;
}
export function canWriteWork(role: ChatRole, action: "task" | "comment" | "configure") {
  return action === "comment" || (action === "configure" ? ["owner", "admin", "manager"].includes(role) : role !== "guest");
}
export function canReadWork(input: { spaceAccess: boolean; role: ChatRole; clientVisible: boolean; parentVisible?: boolean; internal?: boolean }) {
  return input.spaceAccess && (input.role !== "guest" || (input.clientVisible && input.parentVisible !== false && !input.internal));
}
export function validateWorkPeople(ids: string[], people: readonly { id: string; spaceAccess: boolean; role: ChatRole }[], assignees = false) {
  if (ids.some(id => !people.some(p => p.id === id && p.spaceAccess && (!assignees || p.role !== "guest")))) throw new Error("People need space access; guests cannot be assigned.");
  return [...new Set(ids)];
}
function localDay(now: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function workDateGroup(dueDate: string | null, timezone: string, now = new Date()): WorkGroup {
  const today = localDay(now, timezone);
  if (!dueDate) return "No date";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error("Invalid due date.");
  if (dueDate < today) return "Overdue";
  if (dueDate === today) return "Today";
  const end = new Date(`${today}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + (7 - end.getUTCDay()) % 7); // Monday–Sunday calendar week.
  return dueDate <= end.toISOString().slice(0, 10) ? "This week" : "Later";
}
export function groupMyWork<T extends { due_date: string | null }>(tasks: readonly T[], timezone: string, now = new Date()) {
  const groups: Record<WorkGroup, T[]> = { Overdue: [], Today: [], "This week": [], Later: [], "No date": [] };
  for (const task of tasks) groups[workDateGroup(task.due_date, timezone, now)].push(task);
  return groups;
}
export const validateTaskFile = validateFile;
export function taskFilePathMatches(path: string, orgId: string, taskId: string) {
  const parts = path.split("/");
  return parts.length === 4 && parts[0] === orgId && parts[1] === "tasks" && parts[2] === taskId && /^[0-9a-f-]{36}-[a-zA-Z0-9._-]+$/.test(parts[3] ?? "");
}