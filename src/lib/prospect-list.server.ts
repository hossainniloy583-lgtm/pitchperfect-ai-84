import type { ScopeInput } from "./rover-scope";
import { cursorForProspect, decodeProspectCursor, searchPattern, type ProspectFilterCounts, type ProspectListInput } from "./prospect-list";
import { noReplyCutoff } from "./prospect-views";

type ProspectRow = import("@/integrations/supabase/types").Database["public"]["Tables"]["prospects"]["Row"];
type Db = { rpc: (fn: string, args?: Record<string, unknown>) => any };
type Context = { supabase: unknown; userId: string };

/** Implementation behind listProspectPage; live tests exercise this exact handler with their caller-scoped client. */
export async function runListProspectPage(data: ProspectListInput & { scope?: ScopeInput }, context: Context) {
  const { resolveScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, data.scope, "read");
  const org = r.scope.kind === "client" ? r.scope.orgId : null;
  const space = r.scope.kind === "client" ? r.scope.spaceId : null;
  const cursor = decodeProspectCursor(data.cursor);
  if (data.cursor && !cursor) throw new Error("This page cursor is invalid. Return to the first page.");
  const common = {
    _org: org,
    _space: space,
    _q: searchPattern(data.q),
    _stage: data.stage || null,
    _priority: data.priority || null,
    _industry: data.industry || null,
    _starred: data.starred,
    _min_score: data.minScore,
    _max_score: data.maxScore,
    _has_contact: data.hasContact,
    _activity_before: data.activityBefore,
    _activity_after: data.activityAfter,
  };
  const noReplyBefore = data.noReplyDays ? noReplyCutoff(data.noReplyDays) : null;
  const db = r.read as Db;
  const [pageResult, countResult] = await Promise.all([
    db.rpc("prospect_list_page_v3", {
      ...common,
      _sort: data.sort,
      _cursor_value: cursor?.v ?? null,
      _cursor_id: cursor?.id ?? null,
      _limit: data.limit,
      _assignee: data.assignee,
      _not_contacted: data.notContacted,
      _no_reply_before: noReplyBefore,
      _tags: data.tags,
      _custom: data.custom,
    }),
    db.rpc("prospect_filter_counts_v3", {
      ...common,
      _assignee: data.assignee,
      _not_contacted: data.notContacted,
      _no_reply_before: noReplyBefore,
      _tags: data.tags,
      _custom: data.custom,
    }),
  ]);
  if (pageResult.error || countResult.error) throw new Error("Could not load this prospect page.");
  const page = pageResult.data as { items?: ProspectRow[]; total?: number } | null;
  const items = page?.items ?? [];
  const last = items.at(-1);
  return {
    items,
    total: Number(page?.total ?? 0),
    counts: (countResult.data ?? { total: 0, stages: {}, priorities: {}, industries: {}, assignees: {}, tags: {}, starred: 0, withContact: 0 }) as ProspectFilterCounts,
    nextCursor: items.length === data.limit && last ? cursorForProspect(data.sort, last) : null,
  };
}
