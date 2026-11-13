import { z } from "zod";
import { PROSPECT_SORTS } from "./prospect-list";

export const viewFiltersSchema = z.object({
  q: z.string().max(200).optional(),
  stage: z.string().max(80).optional(),
  priority: z.string().max(40).optional(),
  industry: z.string().max(160).optional(),
  starred: z.boolean().optional(),
  minScore: z.number().int().min(0).max(100).optional(),
  maxScore: z.number().int().min(0).max(100).optional(),
  hasContact: z.enum(["yes", "no"]).optional(),
  activityBefore: z.string().date().optional(),
  activityAfter: z.string().date().optional(),
  sort: z.enum(PROSPECT_SORTS).optional(),
  assignee: z.string().max(40).optional(),
  notContacted: z.boolean().optional(),
  noReplyDays: z.number().int().min(1).max(365).optional(),
  tags: z.array(z.string().max(60)).max(20).optional(),
  customField: z.string().uuid().optional(),
  customValue: z.string().max(2000).optional(),
}).strict();
export type ProspectViewFilters = z.infer<typeof viewFiltersSchema>;

export function canWriteProspectView(role: string | null | undefined, shared: boolean, ownerId: string, userId: string): boolean {
  return shared ? ["owner", "admin", "manager"].includes(role ?? "") : ownerId === userId;
}

export const BUILT_IN_VIEWS = [
  { id: "assigned", name: "Assigned to me" },
  { id: "not-contacted", name: "Not contacted" },
  { id: "no-reply-7", name: "No reply in 7 days" },
  { id: "hot", name: "Hot (score 80+)" },
  { id: "starred", name: "Starred" },
] as const;

/** Full replacement patch: applying a view never leaves a previous view's hidden filters behind. */
export function builtInViewFilters(id: string): ProspectViewFilters | null {
  if (id === "assigned") return { assignee: "me", sort: "due" };
  if (id === "not-contacted") return { notContacted: true, sort: "newest" };
  if (id === "no-reply-7") return { noReplyDays: 7, sort: "activity" };
  if (id === "hot") return { minScore: 80, sort: "score" };
  if (id === "starred") return { starred: true, sort: "newest" };
  return null;
}

export function noReplyCutoff(days: number, now = new Date()): string | null {
  if (!Number.isInteger(days) || days < 1 || days > 365) return null;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}
