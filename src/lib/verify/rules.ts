// Verifier Court rulebook: built-in rules, custom literal-only rules, rulebook overrides, freshness.
// Pure and client-safe. The server is the only writer; custom rules can only ADD restrictions.
import { splitSentences, type ClaimIssue } from "../claim-check";
import type { EvidenceItem } from "../evidence";

export type RuleSeverity = "critical" | "warning" | "info";
export type RuleIssue = Omit<ClaimIssue, "severity"> & { severity: RuleSeverity };

export type BuiltinRule = { id: string; name: string; example: string; severity: RuleSeverity; locked: boolean; lockReason?: string };
const LOCK = "Locked on: this protects prospects from false or misleading claims.";
export const BUILTIN_RULES: BuiltinRule[] = [
  { id: "unproven_deliverable", name: "Claims a deliverable that doesn't exist", example: "I've made a mockup of your new homepage.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unproven_full_audit", name: "Claims a full audit that wasn't done", example: "We audited your entire website.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unproven_attachment", name: "Mentions an attachment that doesn't exist", example: "I've attached a short video.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unproven_client", name: "Names a client not in your proof", example: "We worked with Nike.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unproven_result", name: "Quotes a result not in your proof", example: "We helped a cafe grow 40%.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unverified_social", name: "States social metrics Rover never fetched", example: "You have 12k followers.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unfilled_placeholder", name: "Unfilled placeholder", example: "Hi {first_name}, …", severity: "critical", locked: true, lockReason: LOCK },
  { id: "wrong_prospect", name: "Names a different business or city", example: "Hi Bella Pizza team (to Cafe Rio).", severity: "critical", locked: true, lockReason: LOCK },
  { id: "unsupported_guarantee", name: "Guarantees an outcome", example: "We guarantee 50 new leads a month.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "price_not_in_offers", name: "Price that isn't in your offers", example: "It's only $499.", severity: "warning", locked: true, lockReason: LOCK },
  { id: "unmeasured_performance", name: "Speed, ranking or traffic claim without measurement", example: "Your site loads in 8 seconds.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "stale_evidence_critical", name: "Re-check needed: evidence too old or undated", example: "A fact backed only by a 7-month-old capture.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "do_not_contact", name: "Prospect is on your do-not-contact list", example: "Drafting to a company in Knowledge → Do-not-contact.", severity: "critical", locked: true, lockReason: LOCK },
  { id: "voice_banned_phrase", name: "Uses a phrase your Voice bans", example: "“I hope this finds you well” (banned in Knowledge → Voice).", severity: "warning", locked: false },
  { id: "unverified_title", name: "Job title not found in sources", example: "As the CEO of …", severity: "warning", locked: false },
  { id: "stale_evidence", name: "Evidence is getting old", example: "Backed only by a 100-day-old capture.", severity: "warning", locked: false },
  { id: "fake_urgency", name: "Fake urgency", example: "Last chance — only today!", severity: "warning", locked: false },
  { id: "competitor_disparagement", name: "Disparages a competitor", example: "Your current agency is terrible.", severity: "warning", locked: false },
  { id: "spam_signals", name: "Spam signals", example: "FREE!!! Act now", severity: "warning", locked: false },
  { id: "too_long_cold_email", name: "Cold email over 180 words", example: "A 250-word first email.", severity: "warning", locked: false },
  { id: "missing_opt_out", name: "Cold email without an opt-out line", example: "No “reply stop to opt out”.", severity: "warning", locked: false },
  { id: "region_reminder", name: "Regional email reminder (not legal advice)", example: "EU/UK lawful basis; US physical address.", severity: "info", locked: false },
];
export const BUILTIN_IDS = new Set(BUILTIN_RULES.map((r) => r.id));

export type RuleContext = {
  prospect?: { name: string; city: string | null; country: string | null } | null;
  prices?: string[]; // offer price text
  offerText?: string; // offer descriptions (for urgency facts)
  evidence?: EvidenceItem[];
  channel?: string | null; // email, linkedin, follow_up, proposal...
  firstTouch?: boolean;
  isProposal?: boolean;
  banned?: string[]; // Knowledge → Voice banned phrases
  doNotContact?: string | null; // matched do-not-contact entry, if the prospect is on the list
  knownNumbers?: number[]; // numbers from confirmed facts, offers and proof (results/percentages)
};
const PERCENT = /\b\d+(?:\.\d+)?\s?(?:%|percent\b|x\b)/i;

const PLACEHOLDER = /\{\{?\s*[a-z_ ]{2,30}\s*\}?\}|\[(?:first ?name|name|company|business|city|your name|insert[^\]]*)\]|<\s*(?:company|name|first_name|business)\s*>|\bTODO\b|\blorem ipsum\b/i;
const GUARANTEE = /\b(guarantee[ds]?|100% results|risk[- ]free|promise[ds]?)\b/i;
const OUTCOME = /\d|\b(results?|leads?|customers?|sales|revenue|traffic|ranking|rank|growth|bookings|clients)\b/i;
const PRICE = /(?:[$€£৳₹]\s?\d[\d,.]*(?:\s?k)?|\b\d[\d,.]*\s?(?:usd|eur|gbp|bdt|dollars|euros|pounds|taka)\b)/gi;
const PERF = /\b(loads? in \d|load (?:time|speed)|page ?speed|\d+(?:\.\d+)?\s?s(?:ec(?:ond)?s?)? to load|you rank(?:ed)? #?\d|rank(?:ing)? #\d|#\d+ on google|position \d+ on google|\d[\d,.]*\s?(?:k\s)?(?:monthly )?(?:visitors|visits)\b|traffic (?:dropped|fell|is down|is low))/i;
const PERF_CAT = /^(performance|speed|seo|traffic)$/i;
const URGENCY = /\b(only today|today only|last chance|limited (?:spots|time|slots|offer)|ends (?:tonight|today)|act now|hurry|only \d+ (?:spots|slots) left)\b/i;
const DISPARAGE = /\b(your (?:current |old )?(?:agency|developer|designer|competitors?|provider)\b[^.]{0,40}\b(terrible|awful|bad|useless|incompetent|scam|ripping you off|lazy)|(?:competitors?|they) (?:are|is) (?:terrible|awful|useless|incompetent|scammers?))\b/i;
const SPAM_WORDS = /\b(free money|act now|click here|buy now|100% free|no obligation|winner|cash bonus|double your|earn \$|risk free|urgent|congratulations)\b/i;
const OPT_OUT = /\b(unsubscribe|opt[- ]?out|reply (?:"?stop"?|no)|not interested[,]? (?:just )?(?:let me know|reply)|won'?t (?:email|reach out|follow up) again|let me know if you'?d (?:rather|prefer) not)\b/i;
const EU_UK = /\b(uk|united kingdom|england|scotland|wales|ireland|germany|france|spain|italy|netherlands|belgium|sweden|denmark|finland|poland|austria|portugal|greece|czech|hungary|romania|bulgaria|croatia|slovakia|slovenia|estonia|latvia|lithuania|luxembourg|malta|cyprus|eu|europe)\b/i;
const US = /^(us|usa|u\.s\.a?\.?|united states(?: of america)?|america)$/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const priceNumbers = (s: string) => (s.match(/\d[\d,.]*/g) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n));

/** Built-in rule checks added in Phase 2. */
export function runBuiltinRules(text: string, ctx: RuleContext): RuleIssue[] {
  const out: RuleIssue[] = [];
  const sents = splitSentences(text);
  const allowedPrices = new Set((ctx.prices ?? []).flatMap(priceNumbers));
  const p = ctx.prospect;
  const perfEvidence = (ctx.evidence ?? []).some((e) => e.status !== "no_data" && (PERF_CAT.test(e.category) || /\b(load|speed|rank|traffic|visitors)\b/i.test(e.text) && /\d/.test(e.text)));
  for (const s of sents) {
    if (PLACEHOLDER.test(s)) out.push({ sentence: s, rule: "unfilled_placeholder", severity: "critical", reason: "A placeholder was left in the draft.", suggestion: "Replace the placeholder with the real detail." });
    if (GUARANTEE.test(s) && OUTCOME.test(s.replace(GUARANTEE, ""))) out.push({ sentence: s, rule: "unsupported_guarantee", severity: "critical", reason: "Promises or guarantees an outcome.", suggestion: "Describe what you'd do, not a guaranteed result." });
    const prices = s.match(PRICE) ?? [];
    if (prices.length && prices.some((pr) => priceNumbers(pr).some((n) => !allowedPrices.has(n)))) out.push({ sentence: s, rule: "price_not_in_offers", severity: "warning", reason: "Quotes a price that isn't in your saved offers.", suggestion: "Remove the price or add it to an offer first." });
    if (PERF.test(s) && !perfEvidence) out.push({ sentence: s, rule: "unmeasured_performance", severity: "critical", reason: "States a speed, ranking or traffic figure Rover never measured.", suggestion: "Leave out performance numbers." });
    if (URGENCY.test(s) && !(ctx.offerText && URGENCY.test(ctx.offerText))) out.push({ sentence: s, rule: "fake_urgency", severity: "warning", reason: "Creates urgency your offers don't back up.", suggestion: "Remove the deadline." });
    if (DISPARAGE.test(s)) out.push({ sentence: s, rule: "competitor_disparagement", severity: "warning", reason: "Criticises a competitor or current provider.", suggestion: "Focus on what you'd improve instead." });
    const caps = (s.match(/\b[A-Z]{4,}\b/g) ?? []).filter((w) => !/^(HTML|HTTPS?|SEO|URL|CEO|CTA|FAQ|PDF|API)$/.test(w));
    if (caps.length || SPAM_WORDS.test(s)) out.push({ sentence: s, rule: "spam_signals", severity: "warning", reason: caps.length ? "Uses ALL-CAPS words." : "Uses a common spam trigger phrase.", suggestion: "Write it in a calm, normal tone." });
    if (p) {
      // Wrong prospect: "Hi X team" / "at X" naming a different business; or different city.
      const greet = s.match(/^(?:hi|hello|hey|dear)\s+(?:the\s+)?([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,4}?)(?:\s+team|\s+folks|[,!])/i);
      if (greet?.[1]) {
        const g = norm(greet[1]), n = norm(p.name);
        const business = /\bteam\b/i.test(s) || g.split(" ").length > 1; // a lone word is likely a person's first name
        if (business && g && !n.includes(g) && !g.includes(n)) out.push({ sentence: s, rule: "wrong_prospect", severity: "critical", reason: `Greets "${greet[1]}" but this prospect is ${p.name}.`, suggestion: `Use ${p.name}.` });
      }
      if (p.city) {
        const m = s.match(/\b(?:in|from|based in|located in)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\b/);
        const city = m?.[1];
        if (city && /-based|based in|located in|\bin\b/.test(s) && norm(city) !== norm(p.city) && !norm(p.city).includes(norm(city)) && !(p.country && norm(p.country).includes(norm(city))) && KNOWN_CITY.test(city)) out.push({ sentence: s, rule: "wrong_prospect", severity: "critical", reason: `Mentions ${city}, but this prospect is in ${p.city}.`, suggestion: `Use ${p.city}.` });
      }
    }
  }
  if (p?.city) {
    for (const s of sents) {
      const m = s.match(/\b(?:[Ff]or an?|[Aa]s an?)\s+([A-Z][a-z]+)-based\b/);
      if (m?.[1] && norm(m[1]) !== norm(p.city) && !norm(p.city).includes(norm(m[1]))) out.push({ sentence: s, rule: "wrong_prospect", severity: "critical", reason: `Mentions ${m[1]}, but this prospect is in ${p.city}.`, suggestion: `Use ${p.city}.` });
    }
  }
  // Knowledge K2: results/percentages must match a confirmed fact, offer or proof item.
  if (ctx.knownNumbers) {
    const known = new Set(ctx.knownNumbers);
    for (const s of sents) {
      if (!PERCENT.test(s) || PERF.test(s)) continue;
      const nums = (s.match(/\d+(?:\.\d+)?(?=\s?(?:%|percent\b|x\b))/gi) ?? []).map(Number);
      if (nums.some((n) => !known.has(n))) out.push({ sentence: s, rule: "unproven_result", severity: "critical", reason: "Unsupported claim: this result isn't in your confirmed facts, offers or proof.", suggestion: "Remove the number, or add it as proof first." });
    }
  }
  for (const ph of ctx.banned ?? []) {
    const l = ph.toLowerCase();
    const s = sents.find((x) => x.toLowerCase().includes(l));
    if (s) out.push({ sentence: s, rule: "voice_banned_phrase", severity: "warning", reason: `Uses a phrase your Voice bans: “${ph}”.`, suggestion: "Rephrase it in your own voice." });
  }
  if (ctx.doNotContact) out.push({ sentence: "", rule: "do_not_contact", severity: "critical", reason: `This prospect matches your do-not-contact list (“${ctx.doNotContact}”). Sending is blocked.`, suggestion: "Don't contact them, or remove the entry from Knowledge first." });
  const cold = ctx.channel === "email" && ctx.firstTouch !== false;
  if (cold && words(text) > 180) out.push({ sentence: "", rule: "too_long_cold_email", severity: "warning", reason: `This first email is ${words(text)} words; keep it under 180.`, suggestion: "Cut it down to the one point that matters." });
  if (cold && !OPT_OUT.test(text)) out.push({ sentence: "", rule: "missing_opt_out", severity: "warning", reason: "A cold first email should tell them how to opt out.", suggestion: "If this isn't relevant, just reply “no” and I won't follow up." });
  if (p?.country && (ctx.channel === "email" || ctx.channel === "follow_up")) {
    if (EU_UK.test(p.country)) out.push({ sentence: "", rule: "region_reminder", severity: "info", reason: "Reminder for EU/UK prospects: make sure you have a lawful basis for contacting them and include an easy opt-out. This is a reminder, not legal advice.", suggestion: null as never });
    else if (US.test(p.country.trim())) out.push({ sentence: "", rule: "region_reminder", severity: "info", reason: "Reminder for US commercial email: include your physical mailing address and an opt-out. This is a reminder, not legal advice.", suggestion: null as never });
  }
  // de-dupe same rule+sentence
  const seen = new Set<string>();
  return out.filter((i) => { const k = `${i.rule}|${i.sentence}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
// Small list of major cities to avoid flagging ordinary capitalised words after "in".
const KNOWN_CITY = /^(London|Paris|Berlin|Madrid|Rome|Dhaka|Chittagong|Sylhet|Delhi|Mumbai|Karachi|Lahore|Dubai|Doha|Riyadh|Cairo|Lagos|Nairobi|Toronto|Vancouver|Sydney|Melbourne|Auckland|Singapore|Tokyo|Seoul|Manila|Jakarta|Bangkok|Istanbul|Amsterdam|Dublin|Manchester|Birmingham|Glasgow|Edinburgh|Chicago|Boston|Austin|Miami|Seattle|Denver|Atlanta|Dallas|Houston|Phoenix|Brooklyn|Lisbon|Barcelona|Milan|Vienna|Prague|Warsaw|Stockholm|Oslo|Copenhagen|Helsinki|Brussels|Zurich|Geneva|Munich|Hamburg|New York|Los Angeles|San Francisco|San Diego|Las Vegas)$/;

// ---------------- Custom rules ----------------
export const CUSTOM_KINDS = ["banned_phrase", "required_phrase", "max_words", "no_price_first_touch", "no_emoji"] as const;
export type CustomKind = (typeof CUSTOM_KINDS)[number];
export type RequiredScope = "email_first_touch" | "all_emails" | "proposals";
export type CustomRule = { id: string; kind: CustomKind; config: Record<string, unknown>; severity: "critical" | "warning"; enabled: boolean };
export const CUSTOM_RULE_LIMITS: Record<string, number> = { Free: 3, Starter: 10, Pro: 30, Agency: 100 };
export const MAX_PHRASES = 50, MAX_PHRASE_CHARS = 80;

/** Server-side validation. Literal phrases only — never a user regex (ReDoS). Returns a clean config or throws. */
export function validateCustomRule(kind: string, config: unknown, severity: unknown): { kind: CustomKind; config: Record<string, unknown>; severity: "critical" | "warning" } {
  if (!(CUSTOM_KINDS as readonly string[]).includes(kind)) throw new Error("Unknown rule type.");
  if (severity !== "critical" && severity !== "warning") throw new Error("Severity must be critical or warning.");
  const c = (config ?? {}) as Record<string, unknown>;
  const k = kind as CustomKind;
  if (k === "banned_phrase" || k === "required_phrase") {
    const raw = Array.isArray(c["phrases"]) ? c["phrases"] : [];
    if (raw.length === 0) throw new Error("Add at least one phrase.");
    if (raw.length > MAX_PHRASES) throw new Error(`Up to ${MAX_PHRASES} phrases.`);
    const phrases = raw.map((p) => { if (typeof p !== "string") throw new Error("Phrases must be text."); const t = p.replace(/\s+/g, " ").trim(); if (!t) throw new Error("Empty phrase."); if (t.length > MAX_PHRASE_CHARS) throw new Error(`Each phrase must be ${MAX_PHRASE_CHARS} characters or fewer.`); return t; });
    if (k === "required_phrase") {
      const scope = c["scope"];
      if (scope !== "email_first_touch" && scope !== "all_emails" && scope !== "proposals") throw new Error("Pick where the phrase is required.");
      return { kind: k, config: { phrases, scope }, severity };
    }
    return { kind: k, config: { phrases }, severity };
  }
  if (k === "max_words") {
    const n = Number(c["max"]);
    if (!Number.isInteger(n) || n < 20 || n > 2000) throw new Error("Max words must be between 20 and 2000.");
    return { kind: k, config: { max: n }, severity };
  }
  return { kind: k, config: {}, severity };
}

const EMOJI = /\p{Extended_Pictographic}/u;
/** Custom rules only ever add findings. Literal, case-insensitive matching. */
export function runCustomRules(text: string, rules: CustomRule[], ctx: RuleContext): RuleIssue[] {
  const out: RuleIssue[] = [];
  const lower = text.toLowerCase();
  const sents = splitSentences(text);
  const isEmail = ctx.channel === "email" || ctx.channel === "follow_up";
  for (const r of rules) {
    if (!r.enabled) continue;
    const rule = `custom:${r.id}`;
    const phrases = (r.config["phrases"] as string[] | undefined) ?? [];
    if (r.kind === "banned_phrase") {
      for (const ph of phrases) { const l = ph.toLowerCase(); const s = sents.find((x) => x.toLowerCase().includes(l)); if (s) out.push({ sentence: s, rule, severity: r.severity, reason: `Uses a banned phrase: “${ph}”.`, suggestion: "Remove or rephrase it." }); }
    } else if (r.kind === "required_phrase") {
      const scope = r.config["scope"] as RequiredScope;
      const applies = scope === "proposals" ? !!ctx.isProposal : scope === "all_emails" ? isEmail : ctx.channel === "email" && ctx.firstTouch !== false;
      if (applies) for (const ph of phrases) if (!lower.includes(ph.toLowerCase())) out.push({ sentence: "", rule, severity: r.severity, reason: `Must include: “${ph}”.`, suggestion: ph });
    } else if (r.kind === "max_words") {
      const n = words(text), max = Number(r.config["max"]);
      if (n > max) out.push({ sentence: "", rule, severity: r.severity, reason: `${n} words; your limit is ${max}.`, suggestion: "Shorten the draft." });
    } else if (r.kind === "no_price_first_touch") {
      if (ctx.firstTouch !== false && !ctx.isProposal) { const s = sents.find((x) => (x.match(PRICE) ?? []).length); if (s) out.push({ sentence: s, rule, severity: r.severity, reason: "Mentions a price in a first message.", suggestion: "Save pricing for later." }); }
    } else if (r.kind === "no_emoji") {
      const s = sents.find((x) => EMOJI.test(x)); if (s) out.push({ sentence: s, rule, severity: r.severity, reason: "Uses an emoji.", suggestion: "Remove the emoji." });
    }
  }
  return out;
}

// ---------------- Rulebook overrides ----------------
export type BuiltinOverride = { enabled?: boolean; severity?: "warning" | "critical" };
export type RulebookSnapshot = { version: number; overrides: Record<string, BuiltinOverride>; custom: CustomRule[]; aiMode?: import('./phase3').AiMode };
export const EMPTY_RULEBOOK: RulebookSnapshot = { version: 0, overrides: {}, custom: [] };

/** Refuse anything that would relax a locked rule. Warnings may be turned off or raised to critical only. */
export function validateOverride(ruleId: string, o: BuiltinOverride): BuiltinOverride {
  const r = BUILTIN_RULES.find((x) => x.id === ruleId);
  if (!r) throw new Error("Unknown rule.");
  if (r.locked) throw new Error("This rule is locked on and can't be changed.");
  if (o.severity && o.severity !== "warning" && o.severity !== "critical") throw new Error("Bad severity.");
  if (r.severity === "info" && o.severity) throw new Error("Reminders can only be turned on or off.");
  const out: BuiltinOverride = {};
  if (typeof o.enabled === "boolean") out.enabled = o.enabled;
  if (o.severity) out.severity = o.severity;
  return out;
}

/** Apply a rulebook to issues: locked criticals pass untouched; warnings may be disabled or raised. Never lowers. */
export function applyRulebook(issues: RuleIssue[], book: RulebookSnapshot): RuleIssue[] {
  const byId = new Map(BUILTIN_RULES.map((r) => [r.id, r]));
  return issues.flatMap((i) => {
    const b = byId.get(i.rule);
    if (!b || b.locked) return [i];
    const o = book.overrides[i.rule];
    if (!o) return [i];
    if (o.enabled === false) return [];
    if (o.severity === "critical" && i.severity === "warning") return [{ ...i, severity: "critical" as const }];
    return [i];
  });
}

// ---------------- Freshness ----------------
export const FRESH_WARN_DAYS = 90, FRESH_CRIT_DAYS = 180;
export function evidenceAgeDays(fetchedAt: string | null, now = Date.now()) { return fetchedAt ? Math.floor((now - new Date(fetchedAt).getTime()) / 86_400_000) : null; }

/** Sentences backed only by old evidence. Warning >90 days; critical >180 days, or undated evidence stated as a fact. */
export function freshnessIssues(sentences: string[], evidenceBySentence: Record<number, string[]>, evidence: EvidenceItem[], now = Date.now()): (RuleIssue & { index: number })[] {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const out: (RuleIssue & { index: number })[] = [];
  sentences.forEach((s, index) => {
    const items = (evidenceBySentence[index] ?? []).map((id) => byId.get(id)).filter(Boolean) as EvidenceItem[];
    if (!items.length) return;
    const ages = items.map((e) => evidenceAgeDays(e.fetched_at, now));
    const known = ages.filter((a): a is number => a !== null);
    const freshest = known.length ? Math.min(...known) : null;
    const undatedFact = freshest === null && items.some((e) => e.status === "supported_fact");
    if (undatedFact || (freshest !== null && freshest > FRESH_CRIT_DAYS)) out.push({ index, sentence: s, rule: "stale_evidence_critical", severity: "critical", reason: freshest === null ? "Re-check needed: the evidence has no capture date." : `Re-check needed: evidence is ${freshest} days old.`, suggestion: "Use “Re-check evidence” or remove the claim." });
    else if (freshest !== null && freshest > FRESH_WARN_DAYS) out.push({ index, sentence: s, rule: "stale_evidence", severity: "warning", reason: `Evidence is ${freshest} days old.`, suggestion: "Re-check the evidence before sending." });
  });
  return out;
}

export function ruleName(rule: string, custom: { id: string; kind: string }[] = []) {
  const b = BUILTIN_RULES.find((r) => r.id === rule);
  if (b) return b.name;
  if (rule.startsWith("custom:")) { const c = custom.find((x) => `custom:${x.id}` === rule); return c ? `Your rule: ${c.kind.replace(/_/g, " ")}` : "Your custom rule"; }
  return null;
}

// ---------------- Proof ----------------
export const PROOF_KINDS = ["client", "result", "case_study", "deliverable", "testimonial"] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];
export type ProofItem = { id: string; kind: ProofKind; title: string; detail: string | null; metric: string | null; source_url: string | null; file_path: string | null; workspace_id: string | null };
export const PROOF_FILE_TYPES = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
export const PROOF_MAX_BYTES = 10 * 1024 * 1024;
export const SIGNED_URL_SECONDS = 600;
/** Which proof kinds can resolve a finding. */
export const PROOF_FOR_RULE: Record<string, ProofKind[]> = {
  unproven_client: ["client", "case_study", "testimonial"],
  unproven_result: ["result", "case_study"],
  unproven_deliverable: ["deliverable"],
  unproven_attachment: ["deliverable"],
};
/** Testimonials count only with a source link or file. */
export function proofCounts(p: Pick<ProofItem, "kind" | "source_url" | "file_path">) { return p.kind !== "testimonial" || !!(p.source_url || p.file_path); }
/** Turn proof items into the claim-check context strings. */
export function proofToContext(items: ProofItem[]): { proof: string[]; deliverables: string[] } {
  const ok = items.filter(proofCounts);
  return {
    proof: ok.filter((p) => p.kind !== "deliverable").map((p) => [p.title, p.detail ?? "", p.metric ?? ""].join(" ").trim()),
    deliverables: ok.filter((p) => p.kind === "deliverable").map((p) => `${p.title} ${p.detail ?? ""}`.trim()),
  };
}
export function validateProof(input: { kind: string; title: string; detail?: string | null; metric?: string | null; source_url?: string | null }) {
  if (!(PROOF_KINDS as readonly string[]).includes(input.kind)) throw new Error("Pick a proof type.");
  const title = input.title.trim();
  if (title.length < 2 || title.length > 160) throw new Error("Give it a title (2–160 characters).");
  const detail = (input.detail ?? "").trim();
  if (detail.length > 500) throw new Error("Detail must be 500 characters or fewer.");
  const metric = (input.metric ?? "").trim();
  if (metric && (!/\d/.test(metric) || metric.length > 80)) throw new Error("The metric must include a number (80 characters max).");
  let source_url: string | null = null;
  if (input.source_url?.trim()) { try { const u = new URL(input.source_url.trim()); if (u.protocol !== "https:" && u.protocol !== "http:") throw 0; source_url = u.toString(); } catch { throw new Error("The source link must be a web address."); } }
  return { kind: input.kind as ProofKind, title, detail: detail || null, metric: metric || null, source_url };
}
