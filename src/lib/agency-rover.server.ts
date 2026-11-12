// Agency A1c: read-only client prospect/pipeline context for @Rover in a client space.
// Every row is read with the summoner's RLS client through the shared scope helper. No contact details or writes.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export type ClientRoverContext = { prompt: string; ids: string[] };
const money = (v: number | null, currency: string) => v === null ? "value unknown" : `${v} ${currency}`;

export async function loadClientRoverContext(sb: SupabaseClient<Database>, userId: string, orgId: string, spaceId: string | null, query: string): Promise<ClientRoverContext> {
  if (!spaceId) return { prompt: "", ids: [] };
  const { resolveScope, applyScope } = await import("./rover-scope.server");
  const r = await resolveScope({ supabase: sb, userId }, { orgId, spaceId }, "read");
  const { data: space } = await r.read.from("spaces").select("kind,name").eq("org_id", orgId).eq("id", spaceId).maybeSingle();
  if (space?.kind !== "client") return { prompt: "", ids: [] };
  const [prospects, deals, activities] = await Promise.all([
    applyScope(r.read.from("prospects").select("id,business_name,status,outcome,opportunity_score,next_action,next_action_due,updated_at"), r.scope, userId).order("updated_at", { ascending: false }).limit(100),
    applyScope(r.read.from("deals").select("id,prospect_id,title,value,currency,outcome,expected_close,updated_at"), r.scope, userId).order("updated_at", { ascending: false }).limit(100),
    applyScope(r.read.from("prospect_activities").select("id,prospect_id,kind,channel,detail,due_at,created_at"), r.scope, userId).order("created_at", { ascending: false }).limit(30),
  ]);
  const ps = (prospects.data ?? []) as { id: string; business_name: string; status: string; outcome: string | null; opportunity_score: number | null; next_action: string | null; next_action_due: string | null; updated_at: string }[];
  const terms = query.toLowerCase().split(/\W+/).filter(w => w.length > 2);
  const relevant = ps.filter(p => terms.some(t => p.business_name.toLowerCase().includes(t)));
  const selected = (relevant.length ? relevant : ps).slice(0, 40);
  const ids = new Set(selected.map(p => p.id));
  const ds = ((deals.data ?? []) as { id: string; prospect_id: string; title: string; value: number | null; currency: string; outcome: string; expected_close: string | null }[]).filter(d => ids.has(d.prospect_id)).slice(0, 40);
  const acts = ((activities.data ?? []) as { id: string; prospect_id: string; kind: string; channel: string | null; detail: string | null; due_at: string | null; created_at: string }[]).filter(a => ids.has(a.prospect_id)).slice(0, 30);
  const lines = [
    `Client: ${space.name}`,
    ...selected.map(p => `[prospect:${p.id}] ${p.business_name}; stage=${p.status}; outcome=${p.outcome ?? "open"}; score=${p.opportunity_score ?? "unknown"}; next=${p.next_action ?? "unknown"}; due=${p.next_action_due ?? "unknown"}`),
    ...ds.map(d => `[deal:${d.id}] ${d.title}; prospect=prospect:${d.prospect_id}; outcome=${d.outcome}; value=${money(d.value, d.currency)}; expected_close=${d.expected_close ?? "unknown"}`),
    ...acts.map(a => `[activity:${a.id}] prospect=prospect:${a.prospect_id}; kind=${a.kind}; channel=${a.channel ?? "unknown"}; detail=${a.detail ?? "none"}; due=${a.due_at ?? "none"}; at=${a.created_at}`),
  ];
  return {
    prompt: lines.join("\n").slice(0, 18000),
    ids: [...selected.map(p => `prospect:${p.id}`), ...ds.map(d => `deal:${d.id}`), ...acts.map(a => `activity:${a.id}`)],
  };
}

/** Persist only citations the model actually used, and only IDs supplied by the scoped read above. */
export function usedClientCitations(reply: string, supplied: string[]): string[] {
  return supplied.filter(id => reply.includes(`[${id}]`)).slice(0, 80);
}
