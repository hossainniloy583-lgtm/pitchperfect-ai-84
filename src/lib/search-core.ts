import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { SEARCH_LIMITS, SEARCH_TYPES, likePattern, snippetAround, type SearchType } from "./inbox";

export type SearchResults = {
  messages: { id: string; channel_id: string; parent_id: string | null; snippet: string; created_at: string }[];
  tasks: { id: string; space_id: string; title: string; snippet: string }[];
  docs: { id: string; space_id: string; title: string; icon: string | null; snippet: string }[];
  people: { id: string; name: string; title: string | null; avatarUrl: string | null; email: string | null }[];
};
function checked<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }
function merge<T extends { id: string }>(a: T[], b: T[]) { return [...new Map([...a, ...b].map(x => [x.id, x])).values()].slice(0, SEARCH_LIMITS.perType); }

/**
 * Global search through the caller's RLS-scoped client only: messages via channel_access, tasks via task_access
 * (guests: client-visible tasks in their space), docs via doc_access, people via members/workspace_profiles.
 * The search_rate_check RPC counts 30 searches per user per minute in the database.
 */
export async function runSearch(supabase: SupabaseClient<Database>, userId: string, input: { orgId: string; q: string; types?: SearchType[] | undefined }): Promise<SearchResults> {
  const q = input.q.trim().slice(0, SEARCH_LIMITS.maxQuery);
  const types = new Set(input.types?.length ? input.types : SEARCH_TYPES);
  const empty: SearchResults = { messages: [], tasks: [], docs: [], people: [] };
  checked(await supabase.rpc("search_rate_check"));
  if (!q.replace(/\*/g, "").trim()) return empty;
  const pattern = likePattern(q);
  const limit = SEARCH_LIMITS.perType;
  const none = Promise.resolve({ data: [], error: null });
  const [messages, taskTitles, taskBodies, docTitles, docBodies] = await Promise.all([
    types.has("messages") ? supabase.from("messages").select("id,channel_id,parent_id,body,created_at").eq("org_id", input.orgId).is("deleted_at", null).ilike("body", pattern).order("created_at", { ascending: false }).limit(limit) : none,
    types.has("tasks") ? supabase.from("tasks").select("id,space_id,title,description").eq("org_id", input.orgId).is("archived_at", null).ilike("title", pattern).order("updated_at", { ascending: false }).limit(limit) : none,
    types.has("tasks") ? supabase.from("tasks").select("id,space_id,title,description").eq("org_id", input.orgId).is("archived_at", null).ilike("description", pattern).order("updated_at", { ascending: false }).limit(limit) : none,
    types.has("docs") ? supabase.from("space_docs").select("id,space_id,title,icon,body_text").eq("org_id", input.orgId).is("archived_at", null).ilike("title", pattern).order("updated_at", { ascending: false }).limit(limit) : none,
    types.has("docs") ? supabase.from("space_docs").select("id,space_id,title,icon,body_text").eq("org_id", input.orgId).is("archived_at", null).ilike("body_text", pattern).order("updated_at", { ascending: false }).limit(limit) : none,
  ]);
  const out: SearchResults = {
    messages: (checked(messages) ?? []).map(m => ({ id: m.id, channel_id: m.channel_id, parent_id: m.parent_id, created_at: m.created_at, snippet: snippetAround(m.body, q) })),
    tasks: merge(checked(taskTitles) ?? [], checked(taskBodies) ?? []).map(t => ({ id: t.id, space_id: t.space_id, title: t.title, snippet: t.description ? snippetAround(t.description, q, 120) : "" })),
    docs: merge(checked(docTitles) ?? [], checked(docBodies) ?? []).map(d => ({ id: d.id, space_id: d.space_id, title: d.title, icon: d.icon, snippet: d.body_text ? snippetAround(d.body_text, q, 120) : "" })),
    people: [],
  };
  if (types.has("people")) {
    const { loadPeople } = await import("./people.server");
    const needle = q.toLowerCase();
    out.people = (await loadPeople(supabase, input.orgId, userId))
      .filter(p => [p.name, p.title ?? "", p.email ?? ""].some(v => v.toLowerCase().includes(needle)))
      .slice(0, limit).map(p => ({ id: p.id, name: p.name, title: p.title, avatarUrl: p.avatarUrl, email: p.email }));
  }
  return out;
}
