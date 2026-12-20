import { z } from "zod";

export const PROSPECT_PAGE_SIZE = 50;
export const PROSPECT_SORTS = ["newest", "score", "name", "activity", "due", "fit", "timing"] as const;
export type ProspectSort = (typeof PROSPECT_SORTS)[number];

export const prospectListInputSchema = z.object({
  q: z.string().trim().max(200).default(""),
  stage: z.string().trim().max(80).default(""),
  priority: z.string().trim().max(40).default(""),
  industry: z.string().trim().max(160).default(""),
  starred: z.boolean().nullable().default(null),
  minScore: z.number().int().min(0).max(100).nullable().default(null),
  maxScore: z.number().int().min(0).max(100).nullable().default(null),
  hasContact: z.boolean().nullable().default(null),
  activityBefore: z.string().datetime().nullable().default(null),
  activityAfter: z.string().datetime().nullable().default(null),
  sort: z.enum(PROSPECT_SORTS).default("newest"),
  cursor: z.string().max(3000).nullable().default(null),
  limit: z.number().int().min(1).max(PROSPECT_PAGE_SIZE).default(PROSPECT_PAGE_SIZE),
  assignee: z.string().uuid().nullable().default(null),
  notContacted: z.boolean().default(false),
  noReplyDays: z.number().int().min(1).max(365).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).nullable().default(null),
  custom: z.record(z.string().uuid(), z.union([z.string().max(2000), z.number()])).nullable().default(null),
});
export type ProspectListInput = z.infer<typeof prospectListInputSchema>;

/** All search/filter/sort/view changes start at page one; only pagination may keep an explicit cursor. */
export function updateProspectSearch<T extends Record<string, unknown>>(previous: T, patch: Record<string, unknown>, keepCursor = false): Record<string, unknown> {
  return { ...previous, ...patch, ...(keepCursor ? {} : { cursor: undefined }) };
}

/** Escape LIKE metacharacters so search text is literal; the database adds case-insensitive matching. */
export function searchPattern(value: string): string | null {
  const q = value.trim().slice(0, 200);
  return q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
}

export type ProspectCursor = { v: string; id: string };
export function encodeProspectCursor(cursor: ProspectCursor): string {
  return encodeURIComponent(JSON.stringify(cursor));
}
export function decodeProspectCursor(value: string | null | undefined): ProspectCursor | null {
  if (!value) return null;
  try {
    return z.object({ v: z.string().max(2000), id: z.string().uuid() }).parse(JSON.parse(decodeURIComponent(value)));
  } catch {
    return null;
  }
}

/** Cursor values exactly match the database's NULL-safe sort expressions. */
export function cursorForProspect(sort: ProspectSort, row: {
  id: string; created_at: string; business_name: string; opportunity_score: number | null;
  fit_score?: number | null; timing_score?: number | null; last_activity_at?: string | null; next_action_due: string | null;
}): string {
  const v = sort === "fit" ? String(row.fit_score ?? -1) : sort === "timing" ? String(row.timing_score ?? -1) : sort === "score" ? String(row.opportunity_score ?? -1)
    : sort === "name" ? row.business_name.toLowerCase()
      : sort === "activity" ? row.last_activity_at ?? "1970-01-01T00:00:00+00:00"
        : sort === "due" ? row.next_action_due ?? "infinity"
          : row.created_at;
  return encodeProspectCursor({ v, id: row.id });
}

export type ProspectFilterCounts = {
  total: number;
  stages: Record<string, number>;
  priorities: Record<string, number>;
  industries: Record<string, number>;
  assignees: Record<string, number>;
  tags: Record<string, number>;
  starred: number;
  withContact: number;
};
