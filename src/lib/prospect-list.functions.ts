import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { scopeInput } from "./rover-scope";
import {
  cursorForProspect,
  decodeProspectCursor,
  prospectListInputSchema,
  searchPattern,
  type ProspectFilterCounts,
} from "./prospect-list";
import { noReplyCutoff } from "./prospect-views";

const inputSchema = prospectListInputSchema.extend({ scope: scopeInput });
type ProspectRow = import("@/integrations/supabase/types").Database["public"]["Tables"]["prospects"]["Row"];

export const listProspectPage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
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
    const [pageResult, countResult] = await Promise.all([
      r.read.rpc("prospect_list_page_v3", {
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
      r.read.rpc("prospect_filter_counts_v3", {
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
  });

export const listProspectIndustries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: rows, error } = await applyScope(r.read.from("prospects").select("industry"), r.scope, r.userId).order("industry").limit(5000);
    if (error) throw new Error("Could not load industry suggestions.");
    const values: string[] = (rows ?? []).map((row: { industry: string }) => row.industry).filter(Boolean);
    return [...new Set(values)].sort((a, b) => a.localeCompare(b)) as string[];
  });
