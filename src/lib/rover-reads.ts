// Rover context reads. Always called with the SUMMONER's RLS-scoped client, never the service role,
// so Rover sees exactly what the summoner can read: this thread plus the latest 30 channel messages.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { scopeContext, type ContextMessage } from "./agents/workspace-ladder";

const COLUMNS = "id,channel_id,author_id,author_kind,agent_id,body,created_at,deleted_at";
type Row = { id: string; channel_id: string; author_id: string | null; author_kind: string; agent_id: string | null; body: string; created_at: string; deleted_at: string | null };

export async function loadRoverContext(supabase: SupabaseClient<Database>, channelId: string, rootId: string, label: (userId: string | null) => string) {
  const [root, replies, recent] = await Promise.all([
    supabase.from("messages").select(COLUMNS).eq("id", rootId).eq("channel_id", channelId).maybeSingle(),
    supabase.from("messages").select(COLUMNS).eq("channel_id", channelId).eq("parent_id", rootId).is("deleted_at", null).order("created_at", { ascending: false }).limit(50),
    supabase.from("messages").select(COLUMNS).eq("channel_id", channelId).is("parent_id", null).is("deleted_at", null).order("created_at", { ascending: false }).limit(30),
  ]);
  if (root.error || replies.error || recent.error) throw new Error("context_unavailable");
  const toCtx = (m: Row): ContextMessage => ({ id: m.id, channel_id: m.channel_id, author: m.author_kind === "agent" ? "Rover (bot)" : label(m.author_id), body: m.body, created_at: m.created_at, bot: m.author_kind === "agent" });
  const keep = (m: Row) => !m.deleted_at && m.author_kind !== "system";
  const thread = [...(root.data && keep(root.data as Row) ? [root.data as Row] : []), ...((replies.data ?? []) as Row[]).filter(keep).reverse()].map(toCtx);
  return scopeContext(channelId, thread, ((recent.data ?? []) as Row[]).filter(keep).map(toCtx));
}
