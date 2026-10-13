// Contact enrichment providers behind one interface. Each adapter returns only
// data it received from its source; lead-quality rules then decide what may be
// stored. Called inside a single chargeOnce, so fallbacks never charge twice.
import { apolloEnrich, LeadError, webRevealLead } from "./leads.server";
import { checkEmail, isGenericInbox, isValidHttpUrl, normalizeDomain, normalizePhone, normalizeRole, type Confidence } from "./lead-quality";

export type LeadForEnrich = {
  apollo_person_id: string;
  source: string;
  company_name: string | null;
  company_domain: string | null;
  company_website: string | null;
  first_name: string | null;
  last_name: string | null;
};

export type ContactResult = {
  provider: string;
  email: string | null;
  email_status: string | null;
  phone: string | null;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  linkedin_url: string | null;
  city: string | null;
  country: string | null;
  industry: string | null;
  company?: { name?: string | null; domain?: string | null; website?: string | null; employees?: number | null };
  source_url: string | null;
  confidence: Confidence;
  verified: boolean;
  generic_inbox: boolean;
  note: string;
};

export interface EnrichmentProvider {
  id: string;
  /** Max provider calls per reveal (cost ceiling). */
  maxCalls: number;
  timeoutMs: number;
  supports(lead: LeadForEnrich): boolean;
  enrich(lead: LeadForEnrich): Promise<ContactResult | null>;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new LeadError("timeout", "The contact lookup took too long.")), ms))]);
}

const apolloProvider: EnrichmentProvider = {
  id: "apollo",
  maxCalls: 1,
  timeoutMs: 12_000,
  supports: (l) => l.source === "apollo" && !l.apollo_person_id.startsWith("web:") && Boolean(process.env["APOLLO_API_KEY"]),
  async enrich(l) {
    const m = await apolloEnrich(l.apollo_person_id);
    if (!m) return null;
    const org = m.organization ?? {};
    const verified = m.email_status === "verified";
    const check = checkEmail(m.email, { companyDomain: org.primary_domain ?? l.company_domain, providerVerified: verified });
    return {
      provider: "apollo",
      email: check.accept ? m.email!.trim().toLowerCase() : null,
      email_status: check.accept ? (m.email_status ?? "unverified") : null,
      phone: null,
      first_name: m.first_name ?? null,
      last_name: m.last_name ?? null,
      title: normalizeRole(m.title),
      linkedin_url: isValidHttpUrl(m.linkedin_url) ? m.linkedin_url! : null,
      city: m.city ?? null,
      country: m.country ?? null,
      industry: org.industry ?? null,
      company: { name: org.name ?? null, domain: normalizeDomain(org.primary_domain), website: org.website_url ?? null, employees: org.estimated_num_employees ?? null },
      source_url: null,
      confidence: check.confidence,
      verified: verified && check.accept,
      generic_inbox: isGenericInbox(m.email),
      note: check.reason,
    };
  },
};

const webProvider: EnrichmentProvider = {
  id: "public_web",
  maxCalls: 1,
  timeoutMs: 45_000,
  supports: (l) => Boolean(l.company_website || l.company_domain || l.company_name),
  async enrich(l) {
    const w = await webRevealLead(l);
    if (!w) return null;
    const sourceUrl = isValidHttpUrl(w.source_url) ? w.source_url! : null;
    const companyDomain = l.company_domain ?? normalizeDomain(l.company_website);
    const check = checkEmail(w.email, { companyDomain, sourceUrl });
    // A phone is kept only with a public source page.
    const phone = sourceUrl ? normalizePhone(w.phone) : null;
    // A newly named person is kept only when backed by a public source.
    const keepPerson = Boolean(sourceUrl) || Boolean(l.first_name);
    return {
      provider: "public_web",
      email: check.accept ? w.email!.trim().toLowerCase() : null,
      email_status: check.accept ? (isGenericInbox(w.email) ? "public_web_generic" : "public_web") : null,
      phone,
      first_name: keepPerson ? (w.first_name ?? null) : null,
      last_name: keepPerson ? (w.last_name ?? null) : null,
      title: keepPerson ? normalizeRole(w.title) : null,
      linkedin_url: isValidHttpUrl(w.linkedin_url) && /linkedin\.com\//i.test(w.linkedin_url!) ? w.linkedin_url! : null,
      city: w.city ?? null,
      country: w.country ?? null,
      industry: w.industry ?? null,
      source_url: sourceUrl,
      confidence: check.accept ? check.confidence : phone ? "low" : "low",
      verified: false,
      generic_inbox: check.accept && isGenericInbox(w.email),
      note: check.accept ? check.reason : w.email ? `Email discarded: ${check.reason}` : "No public email listed",
    };
  },
};

export const PROVIDERS: EnrichmentProvider[] = [apolloProvider, webProvider];

/** Tries providers in order within a call budget; returns the first usable contact plus provenance. */
export async function enrichContact(lead: LeadForEnrich, budget = 2) {
  const trail: Record<string, unknown>[] = [];
  let last: ContactResult | null = null;
  let calls = 0;
  for (const p of PROVIDERS) {
    if (!p.supports(lead) || calls + p.maxCalls > budget) continue;
    calls += p.maxCalls;
    const at = new Date().toISOString();
    try {
      const r = await withTimeout(p.enrich(lead), p.timeoutMs);
      trail.push({ provider: p.id, step: "reveal", at, outcome: r && (r.email || r.phone) ? "contact" : "none", note: r?.note ?? null, source_url: r?.source_url ?? null });
      if (r) last = r;
      if (r && (r.email || r.phone)) return { result: r, trail };
    } catch (e) {
      trail.push({ provider: p.id, step: "reveal", at, outcome: "error", code: e instanceof LeadError ? e.code : "unknown" });
      // Only fall through on provider-side unavailability; other errors still try the next source.
    }
  }
  return { result: last, trail };
}

export function hasBillableContact(r: ContactResult | null): r is ContactResult {
  return Boolean(r && (r.email || r.phone));
}
