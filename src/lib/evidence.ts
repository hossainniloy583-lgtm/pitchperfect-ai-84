// Structured evidence items. Pure, client-safe.
export type EvidenceStatus = "supported_fact" | "evidence_inference" | "no_data";
export type EvidenceItem = {
  id: string;
  text: string;
  category: string;
  url: string | null;
  publisher: string | null;
  excerpt: string | null;
  fetched_at: string | null;
  confidence: "High" | "Medium" | "Low";
  provenance: "website_fetch" | "user_input" | "model_inference" | "none";
  status: EvidenceStatus;
  downgraded?: string;
};

export const STATUS_LABEL: Record<EvidenceStatus, string> = {
  supported_fact: "Supported fact",
  evidence_inference: "Evidence-based inference",
  no_data: "No data",
};

const NEGATIVE = /\b(no|not|lacks?|lacking|missing|without|doesn'?t|does not|absent|outdated|broken|never)\b/i;
const conf = (v: unknown): EvidenceItem["confidence"] => (v === "High" || v === "Low" ? v : "Medium");

function normUrl(u: string) {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/$/, "")}`.toLowerCase();
  } catch {
    return null;
  }
}

/** Does the excerpt actually appear in the fetched page text? */
export function excerptInSource(excerpt: string, source: string) {
  const clean = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const e = clean(excerpt);
  return e.length >= 4 && clean(source).includes(e.slice(0, 120));
}

export type SourceContext = {
  fetchedUrls: string[]; // final URL + redirect chain actually fetched
  sourceText: string; // fetched page text (headings, ctas, sample...)
  fetchedAt: string | null;
};

/**
 * Normalize model observations into evidence items. A fact only stays a
 * "supported fact" when its URL was actually fetched and its excerpt is
 * found in the fetched text. Negative claims without an excerpt are downgraded.
 */
export function normalizeEvidence(observations: unknown[], ctx: SourceContext): EvidenceItem[] {
  const fetched = new Set(ctx.fetchedUrls.map(normUrl).filter(Boolean) as string[]);
  const fetchedHosts = new Set([...fetched].map((u) => u.split("/")[0]));
  return observations.slice(0, 40).map((raw, i) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const text = String(o["text"] ?? "").slice(0, 500);
    const type = String(o["type"] ?? "unknown");
    const url = typeof o["url"] === "string" && o["url"] ? String(o["url"]).slice(0, 500) : null;
    const excerpt = typeof o["excerpt"] === "string" && o["excerpt"].trim() ? String(o["excerpt"]).slice(0, 300) : null;
    const nu = url ? normUrl(url) : null;
    const urlFetched = !!nu && (fetched.has(nu) || fetchedHosts.has(nu.split("/")[0]));
    const excerptOk = !!excerpt && excerptInSource(excerpt, ctx.sourceText);
    let status: EvidenceStatus = type === "observed" ? "supported_fact" : type === "inferred" ? "evidence_inference" : "no_data";
    let downgraded: string | undefined;
    if (status === "supported_fact" && !(urlFetched || fetched.size) ) {
      status = "no_data";
      downgraded = "Source was not fetched";
    } else if (status === "supported_fact" && !excerptOk) {
      status = "evidence_inference";
      downgraded = NEGATIVE.test(text) ? "Negative claim without a quoted excerpt" : "Excerpt not found in fetched page";
    }
    const host = nu ? (nu.split("/")[0] ?? null) : null;
    return {
      id: String(o["id"] ?? `e${i + 1}`).slice(0, 12),
      text,
      category: String(o["category"] ?? "general").slice(0, 40),
      url: urlFetched ? url : null,
      publisher: urlFetched ? host : null,
      excerpt: excerptOk ? excerpt : null,
      fetched_at: urlFetched || excerptOk ? ctx.fetchedAt : null,
      confidence: status === "supported_fact" ? conf(o["confidence"]) : status === "no_data" ? "Low" : conf(o["confidence"]) === "High" ? "Medium" : conf(o["confidence"]),
      provenance: excerptOk ? "website_fetch" : status === "no_data" ? "none" : "model_inference",
      status,
      ...(downgraded ? { downgraded } : {}),
    };
  });
}

export function freshness(fetchedAt: string | null, now = Date.now()): "fresh" | "aging" | "stale" | "unknown" {
  if (!fetchedAt) return "unknown";
  const days = (now - new Date(fetchedAt).getTime()) / 86_400_000;
  return days <= 30 ? "fresh" : days <= 90 ? "aging" : "stale";
}
