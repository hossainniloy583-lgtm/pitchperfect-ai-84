import { z } from "zod";
import type { Tier } from "./plans";
import { checkClaims } from "./claim-check";

export const RESEARCH_MODES = ["agency_audit", "b2b_account", "local"] as const;
export type ResearchMode = typeof RESEARCH_MODES[number];
export const MODE_LABELS: Record<ResearchMode, string> = { agency_audit: "Agency audit", b2b_account: "B2B account", local: "Local business" };
export const INTERNAL_PAGE_LIMITS = { Free: 1, Starter: 3, Pro: 6, Agency: 10 } as const satisfies Record<Tier, number>;
export const RESEARCH_COST = 1; // One bounded page group, reserved/settled once through chargeUsage.
export function researchAllowed(plan: Tier, mode: ResearchMode) { return plan !== "Free" || mode === "local"; }
export const researchUrlSchema = z.string().url().max(2048).refine(value => /^https?:\/\//i.test(value), "Use an HTTP or HTTPS source URL");
export const sourceSchema = z.object({ url: researchUrlSchema, fetched_at: z.string().datetime(), source_date: z.string().datetime().nullable().optional() });
export type ResearchSource = z.infer<typeof sourceSchema>;
export const claimSchema = z.object({ text: z.string().trim().min(1).max(1000), status: z.enum(["observed", "inferred"]), quote: z.string().max(1000).default(""), sources: z.array(sourceSchema).max(12) });
export type ResearchClaim = z.infer<typeof claimSchema>;
export type ResearchPage = { url: string; fetched_at: string; source_date: string | null; title: string; text: string; html: string; elapsed_ms: number; rendered: boolean };
export type ResearchSignal = { kind: "hiring" | "tech" | "tool_change" | "reviews" | "news"; title: string; url: string; observed_at: string; source_date: string | null; detail: string };
export type ResearchReport = { claims: ResearchClaim[]; pages: Array<Omit<ResearchPage, "text" | "html">>; signals: ResearchSignal[]; research_mode: ResearchMode; rendering: string; news: string };

/** Caller-provided/model citations cannot invent fetches, dates or observed quotes. */
export function filterResearchClaims(raw: unknown[], pages: ResearchPage[]): ResearchClaim[] {
  const known = new Map(pages.map(p => [p.url, p]));
  return raw.flatMap(value => {
    const parsed = claimSchema.safeParse(value);
    if (!parsed.success) return [];
    const claim = parsed.data;
    const sources = claim.sources.flatMap(s => {
      const page = known.get(s.url);
      if (!page) return [];
      if (claim.status === "observed" && (!claim.quote || !page.text.toLowerCase().includes(claim.quote.toLowerCase()))) return [];
      return [{ url: page.url, fetched_at: page.fetched_at, source_date: page.source_date }];
    });
    if (!sources.length || checkClaims(claim.text, { evidence: [], deliverables: [], proof: [], verifiedTitles: [], socialFetched: false }).verdict !== "pass") return [];
    return [{ ...claim, sources }];
  });
}

export function selectResearchPages(home: string, hrefs: string[], limit: number): string[] {
  const root = new URL(home);
  const candidates = new Map<string, number>();
  for (const href of hrefs.slice(0, 500)) {
    try {
      const url = new URL(href, root); url.hash = "";
      if (url.hostname !== root.hostname || !/^https?:$/.test(url.protocol) || url.search || url.pathname === root.pathname || /\.(pdf|jpg|png|zip)$/i.test(url.pathname)) continue;
      const path = url.pathname.toLowerCase();
      const rank = /team|leadership|contact|about|company/.test(path) ? 5 : /services|products|solutions/.test(path) ? 4 : /pricing/.test(path) ? 3 : /careers|jobs/.test(path) ? 2 : /blog|news|press/.test(path) ? 1 : 0;
      if (rank) candidates.set(url.toString(), rank);
    } catch { /* Untrusted malformed href. */ }
  }
  return [...candidates].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).slice(0, Math.max(0, limit)).map(([url]) => url);
}

/** Longest matching robot rule wins; Allow wins ties. Specific Rover groups replace wildcard groups. */
export function robotsAllowed(text: string, rawUrl: string): boolean {
  type Group = { agents: string[]; rules: Array<{ allow: boolean; path: string }> };
  const groups: Group[] = []; let group: Group | null = null; let hadRules = false;
  for (const line of text.split(/\r?\n/)) {
    const clean = line.split("#")[0]?.trim() ?? ""; const at = clean.indexOf(":"); if (at < 0) continue;
    const key = clean.slice(0,at).trim().toLowerCase(), value = clean.slice(at+1).trim();
    if (key === "user-agent") {
      if (!group || hadRules) { group = { agents: [], rules: [] }; groups.push(group); hadRules = false; }
      group.agents.push(value.toLowerCase());
    } else if (group && (key === "allow" || key === "disallow")) { hadRules = true; if (value) group.rules.push({ allow: key === "allow", path: value }); }
  }
  const specific = groups.filter(g => g.agents.some(a => a !== "*" && "rover-ai".includes(a)));
  const selected = specific.length ? specific : groups.filter(g => g.agents.includes("*"));
  const url = new URL(rawUrl); const path = url.pathname + url.search;
  const matches = selected.flatMap(g => g.rules).filter(r => {
    const anchored = r.path.endsWith("$");
    const pattern = (anchored ? r.path.slice(0,-1) : r.path).split("*").map(p => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    try { return new RegExp("^"+pattern+(anchored ? "$" : "")).test(path); } catch { return false; }
  }).sort((a,b) => b.path.replace(/\*/g, "").length-a.path.replace(/\*/g, "").length || Number(b.allow)-Number(a.allow));
  return matches[0]?.allow ?? true;
}
