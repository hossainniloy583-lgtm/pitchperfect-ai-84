// Pure, client-safe lead quality rules: identity keys, validation, contact status.
// No network, no DB — unit tested in __tests__/lead-quality.test.ts.

export type CandidateStatus =
  | "company_found"
  | "decision_maker_found"
  | "contact_public_unverified"
  | "contact_verified"
  | "contact_unavailable"
  | "stale";
export type Confidence = "low" | "medium" | "high";

export const STALE_DAYS = 90;

const LEGAL = /\b(ltd|limited|llc|inc|incorporated|plc|gmbh|co|corp|corporation|company|llp|pty|sa|srl|bv|ag)\b\.?/g;
const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "icloud.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "yandex.com"]);
const GENERIC_LOCAL = /^(info|hello|contact|enquiries|enquiry|inquiries|office|admin|reception|support|sales|team|mail|bookings|booking|help|general|hi)$/;

export function normalizeDomain(input?: string | null): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  try {
    s = new URL(s.includes("://") ? s : `https://${s}`).hostname;
  } catch {
    return null;
  }
  s = s.replace(/^www\./, "").replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}

export function normalizeName(input?: string | null): string {
  return (input ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(LEGAL, " ")
    .replace(/[^a-z0-9]+/g, "");
}

export function normalizePerson(first?: string | null, last?: string | null): string {
  return normalizeName([first, last].filter(Boolean).join(" "));
}

export function normalizeRole(title?: string | null): string | null {
  const t = (title ?? "").trim().replace(/\s+/g, " ");
  return t ? t.slice(0, 120) : null;
}

/**
 * Company identity. A verified domain wins; otherwise name + city, so two
 * franchise branches sharing a name in different cities never merge, and
 * same-named businesses with different domains stay separate.
 */
export function companyKey(c: { company_domain?: string | null; company_website?: string | null; company_name?: string | null; city?: string | null }): string {
  const d = normalizeDomain(c.company_domain) ?? normalizeDomain(c.company_website);
  if (d) return `d:${d}`;
  return `n:${normalizeName(c.company_name)}|${normalizeName(c.city)}`;
}

export function isValidHttpUrl(u?: string | null): boolean {
  if (!u) return false;
  try {
    const x = new URL(u);
    return (x.protocol === "https:" || x.protocol === "http:") && Boolean(normalizeDomain(x.hostname));
  } catch {
    return false;
  }
}

export function isValidEmail(e?: string | null): boolean {
  return Boolean(e && e.length <= 254 && /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e.trim()));
}

/** Accepts international phone numbers with 7–15 digits; returns null when not plausible. */
export function normalizePhone(p?: string | null): string | null {
  if (!p) return null;
  const s = p.trim();
  if (!/^\+?[\d\s().-]+$/.test(s)) return null;
  const digits = s.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || /^(\d)\1+$/.test(digits)) return null;
  return (s.startsWith("+") ? "+" : "") + digits;
}

export function isGenericInbox(email?: string | null): boolean {
  return Boolean(email && GENERIC_LOCAL.test(email.split("@")[0]!.toLowerCase()));
}

function domainMatches(emailDomain: string, company: string) {
  return emailDomain === company || emailDomain.endsWith(`.${company}`) || company.endsWith(`.${emailDomain}`);
}

export type ContactCheck = { accept: boolean; confidence: Confidence; reason: string };

/**
 * Decides whether a provider-returned email may be stored. Never accepts an
 * email we cannot tie to the company or to a public source page.
 */
export function checkEmail(email: string | null | undefined, ctx: { companyDomain?: string | null; sourceUrl?: string | null; providerVerified?: boolean }): ContactCheck {
  if (!isValidEmail(email)) return { accept: false, confidence: "low", reason: "No valid email" };
  const ed = email!.split("@")[1]!.toLowerCase();
  const cd = normalizeDomain(ctx.companyDomain);
  if (ctx.providerVerified) return { accept: true, confidence: "high", reason: "Verified by data provider" };
  const sourced = isValidHttpUrl(ctx.sourceUrl);
  if (cd && domainMatches(ed, cd)) return { accept: true, confidence: sourced ? "medium" : "low", reason: sourced ? "Email on company domain, source page found" : "Email on company domain" };
  if (FREE_MAIL.has(ed) && sourced) return { accept: true, confidence: "low", reason: "Personal-mail address listed on a public page" };
  if (sourced && cd && normalizeDomain(ctx.sourceUrl) && domainMatches(normalizeDomain(ctx.sourceUrl)!, cd))
    return { accept: true, confidence: "low", reason: "Listed on the company's own site" };
  return { accept: false, confidence: "low", reason: "Email could not be tied to this company" };
}

export function deriveStatus(l: {
  first_name?: string | null;
  email?: string | null;
  phone?: string | null;
  email_status?: string | null;
  revealed?: boolean | null;
  attempted?: boolean;
}): CandidateStatus {
  if (l.revealed && l.email && l.email_status === "verified") return "contact_verified";
  if (l.revealed && (l.email || l.phone)) return "contact_public_unverified";
  if (l.attempted) return "contact_unavailable";
  if (l.first_name) return "decision_maker_found";
  return "company_found";
}

export function isStale(lastChecked?: string | null, now = Date.now()): boolean {
  if (!lastChecked) return false;
  const t = Date.parse(lastChecked);
  return Number.isFinite(t) && now - t > STALE_DAYS * 86_400_000;
}

export function effectiveStatus(l: { candidate_status?: string | null; last_checked_at?: string | null }, now = Date.now()): CandidateStatus {
  const s = (l.candidate_status ?? "company_found") as CandidateStatus;
  if ((s === "contact_verified" || s === "contact_public_unverified") && isStale(l.last_checked_at, now)) return "stale";
  return s;
}

/** Shown before a credit is spent. A guide, not a promise. */
export function contactChance(l: { source?: string | null; first_name?: string | null; company_domain?: string | null; company_website?: string | null; provenance?: unknown }): { level: Confidence; label: string } {
  const hint = Array.isArray(l.provenance) && l.provenance.some((p) => (p as { contact_hint?: boolean })?.contact_hint);
  const hasDomain = Boolean(normalizeDomain(l.company_domain) ?? normalizeDomain(l.company_website));
  if (l.source === "apollo" && l.first_name) return { level: "high", label: "Likely: person is in the contact database" };
  if (hasDomain && (hint || l.first_name)) return { level: "medium", label: "Possible: public contact details were seen" };
  if (hasDomain) return { level: "low", label: "Uncertain: only a company website is known" };
  return { level: "low", label: "Unlikely: no website known" };
}

export const READINESS: Record<CandidateStatus, { label: string; ready: boolean }> = {
  contact_verified: { label: "Verified contact", ready: true },
  contact_public_unverified: { label: "Public contact (unverified)", ready: true },
  decision_maker_found: { label: "Decision maker found", ready: false },
  company_found: { label: "Company only", ready: false },
  contact_unavailable: { label: "No contact found", ready: false },
  stale: { label: "Needs recheck", ready: false },
};

/** Merges a batch by company key, keeping the row with the most person data. */
export function dedupeBatch<T extends { company_domain?: string | null; company_website?: string | null; company_name?: string | null; city?: string | null; first_name?: string | null }>(rows: T[]): (T & { company_key: string })[] {
  const out = new Map<string, T & { company_key: string }>();
  for (const r of rows) {
    const k = companyKey(r);
    const prev = out.get(k);
    if (!prev || (!prev.first_name && r.first_name)) out.set(k, { ...r, company_key: k });
  }
  return [...out.values()];
}
