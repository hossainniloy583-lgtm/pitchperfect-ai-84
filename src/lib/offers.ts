/** Structured agency offers (Phase 5). Client-safe: no server imports. */

export const OFFER_SCHEMA_VERSION = 1;

export type OfferStatus = "draft" | "confirmed" | "archived";

export type CitableResult = { text: string; proof_url?: string };

export type OfferFields = {
  description?: string;
  deliverables?: string;
  price_range?: string;
  exclusions?: string;
  target_icp?: string;
  qualifiers?: string;
  disqualifiers?: string;
  outcomes?: string;
  results?: CitableResult[];
  proof_url?: string;
  tone?: string;
  region?: string;
  example_cta?: string;
  approval_phrases?: string;
};

export type Offer = {
  id: string;
  lineage_id: string;
  version: number;
  status: OfferStatus;
  title: string;
  workspace_id: string | null;
  template_id: string | null;
  fields: OfferFields;
};

export const TEXT_FIELDS: { key: Exclude<keyof OfferFields, "results">; label: string; hint: string; step: number }[] = [
  { key: "description", label: "What you do", hint: "One or two plain sentences.", step: 0 },
  { key: "deliverables", label: "Deliverables", hint: "What the client actually receives.", step: 0 },
  { key: "price_range", label: "Typical price range", hint: "e.g. $1,500–$4,000 per project.", step: 0 },
  { key: "exclusions", label: "Not included", hint: "Scope you do not cover.", step: 0 },
  { key: "target_icp", label: "Who it's for", hint: "Industries, size, roles.", step: 1 },
  { key: "qualifiers", label: "Good-fit signals", hint: "Signs a prospect needs this.", step: 1 },
  { key: "disqualifiers", label: "Disqualifiers", hint: "When Rover should not recommend this.", step: 1 },
  { key: "region", label: "Regions served", hint: "Countries or cities.", step: 1 },
  { key: "outcomes", label: "Outcomes", hint: "What usually changes for the client.", step: 2 },
  { key: "proof_url", label: "Case study link", hint: "https:// link to proof.", step: 2 },
  { key: "tone", label: "Brand voice", hint: "How messages about this offer should sound.", step: 3 },
  { key: "example_cta", label: "Example call to action", hint: "e.g. Worth a 15-minute call?", step: 3 },
  { key: "approval_phrases", label: "Approved phrases", hint: "Wording you are happy for Rover to use.", step: 3 },
];

export const WIZARD_STEPS = ["The offer", "Who it's for", "Proof & results", "Voice"];

const MAX = 1500;

/** Sanitize user input into the stored shape. */
export function cleanFields(input: unknown): OfferFields {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: OfferFields = {};
  for (const f of TEXT_FIELDS) {
    const v = raw[f.key];
    if (typeof v === "string" && v.trim()) out[f.key] = v.trim().slice(0, MAX);
  }
  if (out.proof_url && !/^https:\/\/\S+$/i.test(out.proof_url)) delete out.proof_url;
  if (Array.isArray(raw["results"])) {
    out.results = (raw["results"] as unknown[])
      .slice(0, 10)
      .map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>) : {}))
      .map((r) => {
        const text = typeof r["text"] === "string" ? r["text"].trim().slice(0, 500) : "";
        const url = typeof r["proof_url"] === "string" && /^https:\/\/\S+$/i.test(r["proof_url"].trim()) ? r["proof_url"].trim().slice(0, 500) : undefined;
        return url ? { text, proof_url: url } : { text };
      })
      .filter((r) => r.text);
  }
  return out;
}

/** Share of guided fields filled in, 0–100. Title counts as one field. */
export function completion(title: string, fields: OfferFields): number {
  const total = TEXT_FIELDS.length + 2;
  let filled = title.trim() ? 1 : 0;
  for (const f of TEXT_FIELDS) if (fields[f.key]?.trim()) filled++;
  if (fields.results?.length) filled++;
  return Math.round((filled / total) * 100);
}

/** Offers usable for a prospect: confirmed, current, company-wide or the prospect's own client only. */
export function offersInScope<T extends { status: string; workspace_id: string | null }>(offers: T[], workspaceId: string | null): T[] {
  return offers.filter((o) => o.status === "confirmed" && (o.workspace_id === null || (workspaceId !== null && o.workspace_id === workspaceId)));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Match a model-suggested service name to an offered title, or null. */
export function matchOffer(name: string, titles: string[]): string | null {
  const n = norm(name);
  if (!n) return null;
  for (const t of titles) {
    const m = norm(t);
    if (m && (m === n || n.includes(m) || m.includes(n))) return t;
  }
  return null;
}

/** Keep only recommendations matching an offered service; the rest become "ideas outside your offers". */
export function filterRecommendations<R extends { service: string }>(recs: R[], titles: string[]) {
  const kept: (R & { service: string; outside_user_services: false })[] = [];
  const outside: string[] = [];
  for (const r of recs) {
    const t = matchOffer(r.service, titles);
    if (t) kept.push({ ...r, service: t, outside_user_services: false });
    else if (r.service.trim()) outside.push(r.service.trim());
  }
  return { kept, outside };
}

/** Templates: editable starting points, always saved as drafts — never treated as offered until confirmed. */
export const OFFER_TEMPLATES: { id: string; title: string; group: string; fields: OfferFields }[] = [
  { id: "brand-design", group: "Design", title: "Brand identity design", fields: { description: "Logo, colour and type system for a consistent brand.", deliverables: "Logo suite, colour palette, typography, brand guide PDF", target_icp: "New or rebranding small businesses", qualifiers: "Inconsistent logos or visuals across channels", disqualifiers: "Franchise with locked brand guidelines" } },
  { id: "video-social", group: "Video", title: "Short-form social video", fields: { description: "Monthly short videos for social channels.", deliverables: "8–12 edited vertical videos per month", target_icp: "Consumer brands and local services", qualifiers: "Active social accounts with little or no video", disqualifiers: "No social presence and no plans for one" } },
  { id: "seo-local", group: "SEO", title: "Local SEO", fields: { description: "Help local businesses show up in map and nearby searches.", deliverables: "Google Business Profile tune-up, citations, on-page fixes, monthly report", target_icp: "Clinics, trades, restaurants with a physical location", qualifiers: "Weak or incomplete business profile, few reviews", disqualifiers: "Online-only businesses with no service area" } },
  { id: "web-dev", group: "Web development", title: "Website redesign", fields: { description: "A faster, clearer website that turns visitors into enquiries.", deliverables: "Design, build, content migration, basic SEO setup", exclusions: "Ongoing copywriting, hosting fees", target_icp: "Service businesses with outdated sites", qualifiers: "Slow, not mobile-friendly or no clear contact path", disqualifiers: "Site rebuilt in the last 12 months" } },
  { id: "b2b-consulting", group: "B2B consulting", title: "Sales process consulting", fields: { description: "Audit and redesign of how a B2B team finds and closes deals.", deliverables: "Pipeline audit, playbook, CRM setup recommendations", target_icp: "B2B companies with 5–50 staff", qualifiers: "Founder-led sales, no defined pipeline", disqualifiers: "Enterprise teams with an established sales operations function" } },
];
