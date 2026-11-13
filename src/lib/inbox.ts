// Client-safe Inbox, search and profile helpers. Database rules in 0052 are the source of truth;
// these mirror them for UI, validation and tests.

export const NOTIFICATION_KINDS = ["mention", "dm", "thread_reply", "task_assigned", "task_due", "task_comment", "task_status", "doc_mention", "doc_shared", "prospect_assigned"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type ChannelLevel = "all" | "mentions" | "none";
export type InboxFilter = "all" | "mentions" | "assigned" | "unread";
export type InboxTarget =
  | { type: "message"; channelId: string; messageId: string; rootId: string }
  | { type: "task"; taskId: string }
  | { type: "doc"; docId: string; spaceId: string }
  | { type: "prospect"; prospectId: string; orgId: string; spaceId: string };
export type InboxItem = {
  id: string; kind: NotificationKind; created_at: string; read_at: string | null;
  actor: { id: string; name: string; avatarUrl: string | null } | null;
  title: string; preview: string; target: InboxTarget;
};


export const KIND_LABELS: Record<NotificationKind, string> = {
  mention: "Mentions in chat",
  dm: "Direct messages",
  thread_reply: "Replies in threads you're in",
  task_assigned: "Tasks assigned to you",
  task_due: "Task due reminders",
  task_comment: "Comments on your tasks",
  task_status: "Status changes on watched tasks",
  doc_mention: "Mentions in docs",
  doc_shared: "Docs shared with you",
  prospect_assigned: "Prospects assigned to you",
};

export const KIND_VERBS: Record<NotificationKind, string> = {
  mention: "mentioned you",
  dm: "sent you a message",
  thread_reply: "replied in a thread",
  task_assigned: "assigned you a task",
  task_due: "Task due",
  task_comment: "commented on a task",
  task_status: "changed a task's status",
  doc_mention: "mentioned you in a doc",
  doc_shared: "shared a doc with you",
  prospect_assigned: "assigned you a prospect",
};

/** Mirrors inbox_message_trigger: "none" mutes the channel, "mentions" only lets @mentions through. */
export function channelLevelAllows(level: ChannelLevel, kind: "mention" | "dm" | "thread_reply") {
  if (level === "none") return false;
  if (level === "mentions") return kind === "mention";
  return true;
}

/** Mirrors inbox_quiet: minutes since local midnight; windows may wrap past midnight; equal bounds = off. */
export function inQuietHours(minuteOfDay: number, start: number | null, end: number | null) {
  if (start == null || end == null || start === end) return false;
  return start < end ? minuteOfDay >= start && minuteOfDay < end : minuteOfDay >= start || minuteOfDay < end;
}

export function minutesToTime(m: number | null) {
  if (m == null) return "";
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
export function timeToMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]);
  return h < 24 && m < 60 ? h * 60 + m : null;
}

export function matchesInboxFilter(row: { kind: string; read_at: string | null }, filter: InboxFilter) {
  if (filter === "unread") return row.read_at == null;
  if (filter === "mentions") return row.kind === "mention" || row.kind === "doc_mention";
  if (filter === "assigned") return row.kind === "task_assigned" || row.kind === "task_due" || row.kind === "prospect_assigned";
  return true;
}
export const FILTER_KINDS: Record<Exclude<InboxFilter, "all" | "unread">, NotificationKind[]> = {
  mentions: ["mention", "doc_mention"],
  assigned: ["task_assigned", "task_due", "prospect_assigned"],
};

function dayKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
export function safeTimeZone(tz: string | null | undefined) {
  if (!tz) return "UTC";
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } catch { return "UTC"; }
}
/** Today / Earlier in the user's timezone. */
export function groupInbox<T extends { created_at: string }>(rows: T[], timeZone: string, now = new Date()) {
  const tz = safeTimeZone(timeZone);
  const today = dayKey(now, tz);
  const groups: { label: "Today" | "Earlier"; items: T[] }[] = [{ label: "Today", items: [] }, { label: "Earlier", items: [] }];
  for (const row of rows) (dayKey(new Date(row.created_at), tz) === today ? groups[0]! : groups[1]!).items.push(row);
  return groups.filter(g => g.items.length);
}

export function localTime(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat(undefined, { timeZone: safeTimeZone(timeZone), hour: "numeric", minute: "2-digit" }).format(now);
}

// ---------- Search ----------
export const SEARCH_TYPES = ["messages", "tasks", "docs", "people"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];
export const SEARCH_LIMITS = { perType: 20, maxQuery: 100, perMinute: 30 } as const;

/** Escapes LIKE metacharacters so user input matches literally. `*` is PostgREST's wildcard alias, so it is dropped. */
export function likePattern(q: string) {
  const clean = q.trim().slice(0, SEARCH_LIMITS.maxQuery).replace(/\*/g, "");
  return `%${clean.replace(/[\\%_]/g, "\\$&")}%`;
}

/** Splits text into plain segments for highlighting; rendered as text nodes, never HTML. */
export function highlightParts(text: string, q: string) {
  const needle = q.trim().toLowerCase();
  if (!needle) return [{ text, match: false }];
  const parts: { text: string; match: boolean }[] = [];
  const lower = text.toLowerCase();
  let at = 0;
  for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, at)) {
    if (i > at) parts.push({ text: text.slice(at, i), match: false });
    parts.push({ text: text.slice(i, i + needle.length), match: true });
    at = i + needle.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), match: false });
  return parts;
}

/** A short excerpt around the first match so full bodies never travel to the search list. */
export function snippetAround(text: string, q: string, max = 160) {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const i = flat.toLowerCase().indexOf(q.trim().toLowerCase());
  const start = Math.max(0, Math.min(i < 0 ? 0 : i - Math.floor(max / 3), flat.length - max));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + max).trim()}${start + max < flat.length ? "…" : ""}`;
}

// ---------- Profiles ----------
export const AVATAR_LIMITS = { maxBytes: 2 * 1024 * 1024, signedUrlSeconds: 600 } as const;
export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

/** Identifies an image by its leading bytes; the declared type must agree. */
export function sniffImage(bytes: Uint8Array): AvatarType | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47 && b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a) return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38 && (b(4) === 0x37 || b(4) === 0x39) && b(5) === 0x61) return "image/gif";
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "image/webp";
  return null;
}
export function validateAvatar(mime: string, bytes: Uint8Array): AvatarType {
  if (!bytes.length) throw new Error("Choose an image.");
  if (bytes.length > AVATAR_LIMITS.maxBytes) throw new Error("Avatar must be 2 MB or smaller.");
  if (!(AVATAR_TYPES as readonly string[]).includes(mime)) throw new Error("Use a PNG, JPEG, WebP or GIF image.");
  const actual = sniffImage(bytes);
  if (!actual || actual !== mime) throw new Error("That file isn't a valid image of the type it claims.");
  return actual;
}

export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words.at(-1)?.[0] ?? "" : "")).toUpperCase();
}

/** Display-name preference: profile name, then own account name, then email local part (never for guests), then a neutral label. */
export function displayName(p: { displayName?: string | null; fullName?: string | null; email?: string | null; id: string }) {
  return p.displayName?.trim() || p.fullName?.trim() || p.email?.split("@")[0]?.trim() || `Member ${p.id.slice(0, 6)}`;
}

export function activeStatus(p: { status_emoji: string | null; status_text: string | null; status_expires_at: string | null }, now = Date.now()) {
  if (!p.status_emoji && !p.status_text) return null;
  if (p.status_expires_at && Date.parse(p.status_expires_at) <= now) return null;
  return { emoji: p.status_emoji, text: p.status_text, expiresAt: p.status_expires_at };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseInboxNotice(payload: unknown): { notificationId?: string } {
  const id = (payload as Record<string, unknown> | null)?.["notificationId"];
  return typeof id === "string" && uuid.test(id) ? { notificationId: id } : {};
}
