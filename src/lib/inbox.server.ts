import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { FILTER_KINDS, type InboxFilter, type InboxItem, type NotificationKind } from "./inbox";

function checked<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }
const short = (s: string, n = 140) => { const flat = s.replace(/\s+/g, " ").trim(); return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat; };
const PAGE = 50;

/**
 * Notification rows carry no bodies. Previews are read here through the caller's RLS client, so someone
 * who lost access to a message, task or doc also loses its preview (and the row itself via inbox_visible).
 */
export async function loadInboxPage(supabase: SupabaseClient<Database>, userId: string, input: { orgId: string; filter: InboxFilter; cursor?: { createdAt: string; id: string } | null | undefined }) {
  let query = supabase.from("notifications").select("id,kind,subject_type,subject_id,actor_id,space_id,created_at,read_at")
    .eq("org_id", input.orgId).eq("user_id", userId).is("archived_at", null)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
  if (input.filter === "unread") query = query.is("read_at", null);
  if (input.filter === "mentions" || input.filter === "assigned") query = query.in("kind", FILTER_KINDS[input.filter]);
  if (input.cursor) query = query.or(`created_at.lt.${input.cursor.createdAt},and(created_at.eq.${input.cursor.createdAt},id.lt.${input.cursor.id})`);
  const rows = checked(await query) ?? [];
  const of = (t: string) => rows.filter(r => r.subject_type === t).map(r => r.subject_id);
  const commentIds = of("task_comment");
  const [messages, comments, docs, prospects] = await Promise.all([
    of("message").length ? supabase.from("messages").select("id,channel_id,parent_id,body,deleted_at").in("id", of("message")) : Promise.resolve({ data: [], error: null }),
    commentIds.length ? supabase.from("task_comments").select("id,task_id,body,deleted_at").in("id", commentIds) : Promise.resolve({ data: [], error: null }),
    of("doc").length ? supabase.from("space_docs").select("id,space_id,title,icon").in("id", of("doc")) : Promise.resolve({ data: [], error: null }),
    of("prospect").length ? supabase.from("prospects").select("id,business_name,org_id,space_id").in("id", of("prospect")) : Promise.resolve({ data: [], error: null }),
  ]);
  const messageRows = checked(messages) ?? [];
  const commentRows = checked(comments) ?? [];
  const docRows = checked(docs) ?? [];
  const prospectRows = checked(prospects) ?? [];
  const taskIds = [...new Set([...of("task"), ...commentRows.map(c => c.task_id)])];
  const channelIds = [...new Set(messageRows.map(m => m.channel_id))];
  const [tasks, channels] = await Promise.all([
    taskIds.length ? supabase.from("tasks").select("id,title").in("id", taskIds) : Promise.resolve({ data: [], error: null }),
    channelIds.length ? supabase.from("channels").select("id,name,kind").in("id", channelIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const taskRows = checked(tasks) ?? [];
  const channelRows = checked(channels) ?? [];
  const { loadPeople } = await import("./people.server");
  const people = rows.some(r => r.actor_id) ? await loadPeople(supabase, input.orgId, userId) : [];
  const items: InboxItem[] = [];
  for (const r of rows) {
    const person = r.actor_id ? people.find(p => p.id === r.actor_id) : undefined;
    const actor = r.actor_id ? { id: r.actor_id, name: person?.name ?? "A teammate", avatarUrl: person?.avatarUrl ?? null } : null;
    const base = { id: r.id, kind: r.kind as NotificationKind, created_at: r.created_at, read_at: r.read_at, actor };
    if (r.subject_type === "message") {
      const m = messageRows.find(x => x.id === r.subject_id);
      if (!m || m.deleted_at) continue;
      const c = channelRows.find(x => x.id === m.channel_id);
      items.push({ ...base, title: c ? (c.kind === "public" || c.kind === "private" ? `#${c.name}` : "Direct message") : "Conversation", preview: short(m.body), target: { type: "message", channelId: m.channel_id, messageId: m.id, rootId: m.parent_id ?? m.id } });
    } else if (r.subject_type === "task" || r.subject_type === "task_comment") {
      const comment = r.subject_type === "task_comment" ? commentRows.find(x => x.id === r.subject_id) : undefined;
      if (r.subject_type === "task_comment" && (!comment || comment.deleted_at)) continue;
      const taskId = comment?.task_id ?? r.subject_id;
      const t = taskRows.find(x => x.id === taskId);
      if (!t) continue;
      items.push({ ...base, title: t.title, preview: comment ? short(comment.body) : "", target: { type: "task", taskId } });
    } else if (r.subject_type === "doc") {
      const d = docRows.find(x => x.id === r.subject_id);
      if (!d) continue;
      items.push({ ...base, title: `${d.icon ? `${d.icon} ` : ""}${d.title}`, preview: "", target: { type: "doc", docId: d.id, spaceId: d.space_id } });
    } else if (r.subject_type === "prospect") {
      const p = prospectRows.find(x => x.id === r.subject_id);
      if (!p?.org_id || !p.space_id) continue;
      items.push({ ...base, title: p.business_name, preview: "", target: { type: "prospect", prospectId: p.id, orgId: p.org_id, spaceId: p.space_id } });
    }
  }
  const last = rows.at(-1);
  return { items, nextCursor: rows.length === PAGE && last ? { createdAt: last.created_at, id: last.id } : null };
}
