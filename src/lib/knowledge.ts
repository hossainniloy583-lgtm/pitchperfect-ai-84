/**
 * Knowledge (K1) — pure, client-safe rules: sections, upload validation, text normalisation,
 * chunking, quote verification, dedupe/conflict detection, readiness and citation parsing.
 * No server imports here; server code lives in knowledge.server.ts.
 */
import { getDomain } from "tldts";

export const KNOWLEDGE_SECTIONS = [
  "identity", "goals", "services", "ideal_client", "disqualifiers", "do_not_contact", "proof", "tone",
  "sales_process", "approvals", "faq", "objections", "voice",
] as const;
export type KnowledgeSection = (typeof KNOWLEDGE_SECTIONS)[number];

export const SECTION_LABEL: Record<KnowledgeSection, string> = {
  identity: "Company identity", goals: "Goals & time zone", services: "Services, offers & prices", ideal_client: "Ideal client",
  disqualifiers: "Disqualifiers", do_not_contact: "Do-not-contact & existing customers", proof: "Proof & case studies",
  tone: "Tone & claims", sales_process: "Sales process & questions", approvals: "Approval preferences",
  faq: "Sales FAQs", objections: "Objections & answers", voice: "Voice examples & banned phrases",
};
/** Field wording per section: FAQ label = question, value = answer, and so on. */
export const SECTION_FIELDS: Partial<Record<KnowledgeSection, { label: string; value: string }>> = {
  faq: { label: "Question", value: "Answer" },
  objections: { label: "Objection", value: "How you answer it" },
  voice: { label: "Good example, bad example or banned phrase", value: "The example text or phrase" },
};

export const KNOWLEDGE_LIMITS = {
  maxFileBytes: 10 * 1024 * 1024,
  maxSources: 100,
  maxTotalBytes: 50 * 1024 * 1024,
  sourcesPerHour: 20,
  maxPasteChars: 50_000,
  maxPages: 10,
  chunkSize: 1500,
  chunkOverlap: 200,
  maxChunk: 2000,
  maxSuggestions: 25,
  askPerHour: 30,
  topChunks: 8,
  staleDays: 120,
  maxQuestion: 500,
  signedUrlSeconds: 600,
  maxExtractChars: 400_000,
  /** Team (workspace org) library quota, counted against the org rather than the person adding. */
  orgMaxSources: 300,
  orgMaxTotalBytes: 200 * 1024 * 1024,
} as const;

type DocNode = { type?: string; text?: string; content?: DocNode[] };
const DOC_BLOCKS = new Set(["paragraph", "heading", "listItem", "blockquote", "codeBlock", "taskItem", "tableRow"]);
function docText(n: DocNode | null | undefined, out: string[] = []): string[] {
  if (!n) return out;
  if (n.type === "text" && typeof n.text === "string") out.push(n.text);
  if (n.type === "hardBreak") out.push("\n");
  n.content?.forEach((c) => docText(c, out));
  if (n.type && DOC_BLOCKS.has(n.type)) out.push("\n\n");
  return out;
}
/** Plain text of a workspace Doc (editor JSON), capped to the extraction limit. */
export function docPlainText(body: unknown): string {
  return docText(body as DocNode).join("").slice(0, KNOWLEDGE_LIMITS.maxExtractChars);
}

/** Org source files always live at knowledge-files/org/{org_id}/{source_id}. */
export const orgFilePath = (orgId: string, sourceId: string) => `org/${orgId}/${sourceId}`;

/** Who may add a team source directly, and who may only suggest one for review. */
export function orgSourceMode(role: string | null): "add" | "suggest" | null {
  if (role === "owner" || role === "admin") return "add";
  if (role === "manager" || role === "member") return "suggest";
  return null;
}

export type FileKind = "pdf" | "docx" | "txt" | "md" | "csv";
export const FILE_MIME: Record<FileKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain", md: "text/markdown", csv: "text/csv",
};
export const ACCEPT_ATTR = ".pdf,.docx,.txt,.md,.csv";

export function fileExtension(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

/** Extension check only (before upload). */
export function checkUploadMeta(name: string, size: number): { ok: true; kind: FileKind } | { ok: false; reason: string } {
  const ext = fileExtension(name);
  if (!(ext in FILE_MIME)) return { ok: false, reason: "Only PDF, DOCX, TXT, MD or CSV files can be added." };
  if (!Number.isFinite(size) || size <= 0) return { ok: false, reason: "That file is empty." };
  if (size > KNOWLEDGE_LIMITS.maxFileBytes) return { ok: false, reason: "Files can be up to 10 MB." };
  return { ok: true, kind: ext as FileKind };
}

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);
const PDF_SIG = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP_SIG = [0x50, 0x4b, 0x03, 0x04]; // PK\3\4

/** Extension AND magic bytes must agree; text kinds must be valid UTF-8 with no binary bytes. */
export function detectFileType(name: string, bytes: Uint8Array): { ok: true; kind: FileKind; mime: string } | { ok: false; reason: string } {
  const meta = checkUploadMeta(name, bytes.byteLength);
  if (!meta.ok) return meta;
  const kind = meta.kind;
  if (kind === "pdf") return startsWith(bytes, PDF_SIG) ? { ok: true, kind, mime: FILE_MIME.pdf } : { ok: false, reason: "This file isn't a real PDF." };
  if (kind === "docx") return startsWith(bytes, ZIP_SIG) ? { ok: true, kind, mime: FILE_MIME.docx } : { ok: false, reason: "This file isn't a real Word (.docx) document." };
  if (startsWith(bytes, PDF_SIG) || startsWith(bytes, ZIP_SIG)) return { ok: false, reason: "The file contents don't match its .txt/.md/.csv name." };
  const head = bytes.subarray(0, 8192);
  for (const b of head) if (b === 0 || (b < 0x09) || (b > 0x0d && b < 0x20 && b !== 0x1b)) return { ok: false, reason: "This file contains binary data, not text." };
  try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return { ok: false, reason: "Text files must be UTF-8." }; }
  return { ok: true, kind, mime: FILE_MIME[kind] };
}

/** NFKC, no control characters, single spaces, at most one blank line between paragraphs. */
export function normalizeText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n").map((l) => l.trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** ~size-character chunks on paragraph/sentence/word boundaries, each starting with ~overlap of the previous. */
export function chunkText(text: string, size: number = KNOWLEDGE_LIMITS.chunkSize, overlap: number = KNOWLEDGE_LIMITS.chunkOverlap): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const max = KNOWLEDGE_LIMITS.maxChunk;
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size);
    if (end < clean.length) {
      const window = clean.slice(start, end);
      const minCut = Math.floor(size * 0.5);
      const para = window.lastIndexOf("\n\n");
      const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "), window.lastIndexOf("\n"));
      const space = window.lastIndexOf(" ");
      const cut = para >= minCut ? para + 2 : sentence >= minCut ? sentence + 1 : space >= minCut ? space + 1 : window.length;
      end = start + cut;
    }
    const piece = clean.slice(start, end).trim().slice(0, max);
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    let next = Math.max(end - overlap, start + 1);
    const sp = clean.indexOf(" ", next);
    if (sp !== -1 && sp < end) next = sp + 1; // start the overlap on a word boundary
    start = next;
  }
  return chunks;
}

/** Lowercased, quote/dash-folded, single-spaced text for verbatim matching. */
export function matchable(s: string): string {
  return s.normalize("NFKC").toLowerCase()
    .replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\u2026/g, "...")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ").trim();
}

/** Every numeric token (commas stripped, 1.5k → 1500). */
export function extractAmounts(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?(?![\w])/g)) {
    let n = Number(m[1]!.replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    if (m[2]?.toLowerCase() === "k") n *= 1000;
    if (m[2]?.toLowerCase() === "m") n *= 1_000_000;
    out.push(n);
  }
  return out;
}

export type CandidateFact = { section: string; label: string; value: string; quote: string };
export type VerifiedFact = { section: KnowledgeSection; label: string; value: string; quote: string };

const SENTENCE_START = /(^|[.!?:;\n]\s*)$/;
/** Capitalised words that are not the first word of a sentence: likely names. */
function properNouns(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/[A-Z][a-zA-Z&'’-]{2,}/g)) {
    const before = s.slice(0, m.index ?? 0);
    if (!SENTENCE_START.test(before)) out.push(m[0]);
  }
  return out;
}

/**
 * Server-side filter for AI-proposed facts: each needs a verbatim quote found in the source; no
 * number (price, result, revenue, capacity) may appear in the fact unless it is in the quote; and
 * no name may appear unless it is in the source. Duplicates within the batch are dropped.
 */
export function verifyFacts(candidates: unknown, sourceText: string, max: number = KNOWLEDGE_LIMITS.maxSuggestions): VerifiedFact[] {
  if (!Array.isArray(candidates)) return [];
  const source = matchable(sourceText);
  const seen = new Set<string>();
  const out: VerifiedFact[] = [];
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const r = c as Record<string, unknown>;
    const section = String(r["section"] ?? "");
    const label = String(r["label"] ?? "").trim().slice(0, 120);
    const value = String(r["value"] ?? "").trim().slice(0, 2000);
    const quote = String(r["quote"] ?? "").trim();
    if (!(KNOWLEDGE_SECTIONS as readonly string[]).includes(section) || !label || !value) continue;
    const q = matchable(quote);
    if (q.length < 8 || quote.length > 400 || !source.includes(q)) continue;
    const quoteNums = new Set(extractAmounts(quote));
    if (extractAmounts(`${label} ${value}`).some((n) => !quoteNums.has(n))) continue;
    if (properNouns(`${label}. ${value}`).some((w) => !source.includes(matchable(w)))) continue;
    const key = `${section}|${matchable(label)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ section: section as KnowledgeSection, label, value, quote: quote.slice(0, 400) });
    if (out.length >= max) break;
  }
  return out;
}

const STOP = new Set("a an and are as at be by can do does for from has have how i in is it its me my of on or our so that the their them they this to us was we what when where which who why will with you your yours".split(" "));
export function keywords(s: string): string[] {
  return [...new Set(matchable(s).replace(/[^a-z0-9£$€% ]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w)))];
}
function similarText(a: string, b: string): boolean {
  const x = matchable(a), y = matchable(b);
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const ka = new Set(keywords(a)), kb = new Set(keywords(b));
  if (!ka.size || !kb.size) return false;
  let both = 0;
  for (const w of ka) if (kb.has(w)) both++;
  return both / (ka.size + kb.size - both) >= 0.6;
}

export type FactLite = { id: string; section: string; label: string; value: string; workspace_id: string | null; status?: string; checked_at?: string };

/** Proposed fact vs confirmed facts in the same scope: new, already known, or conflicting. */
export function classifySuggestion(p: FactLite, confirmed: FactLite[]): { state: "new" } | { state: "known"; id: string } | { state: "conflict"; id: string; value: string } {
  const label = matchable(p.label);
  const same = confirmed.filter((f) => f.section === p.section && (f.workspace_id ?? null) === (p.workspace_id ?? null) && f.id !== p.id);
  const sameLabel = same.filter((f) => matchable(f.label) === label || similarText(f.label, p.label));
  const known = sameLabel.find((f) => similarText(f.value, p.value)) ?? same.find((f) => similarText(f.value, p.value) && similarText(`${f.label} ${f.value}`, `${p.label} ${p.value}`));
  if (known) return { state: "known", id: known.id };
  const clash = sameLabel[0];
  if (clash) return { state: "conflict", id: clash.id, value: clash.value };
  return { state: "new" };
}

export type OfferLite = { id: string; title: string; status: string; workspace_id: string | null; price_range?: string | null };
export type Conflict =
  | { kind: "facts"; key: string; section: string; label: string; facts: FactLite[] }
  | { kind: "offer_price"; key: string; fact: FactLite; offer: OfferLite };

/** Deterministic: same section+label+scope with different values, or a fact price that differs from the matching offer. */
export function findConflicts(confirmed: FactLite[], offers: OfferLite[]): Conflict[] {
  const out: Conflict[] = [];
  const groups = new Map<string, FactLite[]>();
  for (const f of confirmed) {
    const k = `${f.section}|${matchable(f.label)}|${f.workspace_id ?? ""}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  for (const [key, facts] of groups) {
    if (facts.length < 2) continue;
    const distinct = facts.filter((f, i) => !facts.slice(0, i).some((g) => matchable(g.value) === matchable(f.value)));
    if (distinct.length > 1) out.push({ kind: "facts", key: `facts:${key}`, section: facts[0]!.section, label: facts[0]!.label, facts: distinct });
  }
  for (const f of confirmed) {
    if (f.section !== "services") continue;
    const fa = extractAmounts(f.value);
    if (!fa.length) continue;
    const lab = matchable(f.label);
    for (const o of offers) {
      if (o.status !== "confirmed" || !o.price_range || (o.workspace_id ?? null) !== (f.workspace_id ?? null)) continue;
      const t = matchable(o.title);
      if (!t || !(lab.includes(t) || t.includes(lab))) continue;
      const oa = extractAmounts(o.price_range);
      if (!oa.length) continue;
      const same = fa.length === oa.length && [...fa].sort((a, b) => a - b).every((n, i) => n === [...oa].sort((a, b) => a - b)[i]);
      if (!same) out.push({ kind: "offer_price", key: `offer:${f.id}:${o.id}`, fact: f, offer: o });
    }
  }
  return out;
}

export function staleFacts<T extends { checked_at: string; status?: string }>(facts: T[], now = Date.now(), days: number = KNOWLEDGE_LIMITS.staleDays): T[] {
  const cutoff = now - days * 86_400_000;
  return facts.filter((f) => (f.status ?? "confirmed") === "confirmed" && Date.parse(f.checked_at) < cutoff);
}

// ------------------------------------------------------------------ readiness

export type EssentialKey = "company" | "offers" | "ideal_client" | "disqualifiers" | "proof" | "voice" | "sales" | "rules";
export type EssentialStatus = "missing" | "partial" | "good";
export type FixAction =
  | { kind: "fact"; section: KnowledgeSection }
  | { kind: "settings"; tab: "profile" | "offers" | "ai" }
  | { kind: "proof" }
  | { kind: "library" };
export type Essential = { key: EssentialKey; label: string; status: EssentialStatus; have: { text: string; from: "Settings" | "Offers" | "Proof library" | "Facts" | "Library" }[]; fix: FixAction; fixLabel: string };

export type ReadinessInput = {
  profile: { agency_name?: string | null; website?: string | null; agency_description?: string | null; target_markets?: string | null; target_industries?: string | null; outreach_tone?: string | null } | null;
  services: { service_name: string; typical_pricing?: string | null }[];
  offers: { status: string; title: string; workspace_id: string | null; fields: { price_range?: string | undefined; target_icp?: string | undefined; disqualifiers?: string | undefined; tone?: string | undefined; results?: unknown[] | undefined } }[];
  proofCount: number;
  facts: { section: string; status: string; workspace_id: string | null }[];
  readySources: number;
};

const has = (v: string | null | undefined) => Boolean(v && v.trim());
const level = (n: number, good: number): EssentialStatus => (n >= good ? "good" : n > 0 ? "partial" : "missing");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** 0–100 across 8 essentials (Good = 1, Partial = 0.5), computed from every existing source. Company scope only. */
export function computeReadiness(input: ReadinessInput): { score: number; essentials: Essential[] } {
  const p = input.profile ?? {};
  const facts = input.facts.filter((f) => f.status === "confirmed" && !f.workspace_id);
  const count = (...s: string[]) => facts.filter((f) => s.includes(f.section)).length;
  const offers = input.offers.filter((o) => o.status === "confirmed" && !o.workspace_id);
  const e: Essential[] = [];

  const companyHave: Essential["have"] = [];
  if (has(p.agency_name)) companyHave.push({ text: `Name: ${p.agency_name}`, from: "Settings" });
  if (has(p.agency_description)) companyHave.push({ text: "Company description", from: "Settings" });
  if (has(p.website)) companyHave.push({ text: `Website: ${p.website}`, from: "Settings" });
  if (count("identity", "goals")) companyHave.push({ text: plural(count("identity", "goals"), "company fact"), from: "Facts" });
  if (input.readySources) companyHave.push({ text: plural(input.readySources, "library source"), from: "Library" });
  const companyPts = (has(p.agency_name) ? 1 : 0) + (has(p.agency_description) ? 1 : 0) + count("identity", "goals") + (input.readySources ? 1 : 0);
  e.push({ key: "company", label: "Company", status: level(companyPts, 2), have: companyHave, fix: { kind: "settings", tab: "profile" }, fixLabel: "Fill in Settings" });

  const priced = offers.filter((o) => has(o.fields.price_range)).length;
  const offerHave: Essential["have"] = [];
  if (offers.length) offerHave.push({ text: `${plural(offers.length, "confirmed offer")} (${priced} with prices)`, from: "Offers" });
  if (input.services.length) offerHave.push({ text: plural(input.services.length, "service"), from: "Settings" });
  if (count("services")) offerHave.push({ text: plural(count("services"), "service fact"), from: "Facts" });
  const offerStatus: EssentialStatus = priced > 0 || (offers.length && count("services")) ? "good" : offers.length || input.services.length || count("services") ? "partial" : "missing";
  e.push({ key: "offers", label: "Offers", status: offerStatus, have: offerHave, fix: { kind: "settings", tab: "offers" }, fixLabel: "Open Offers" });

  const icpOffers = offers.filter((o) => has(o.fields.target_icp)).length;
  const icpHave: Essential["have"] = [];
  if (has(p.target_industries)) icpHave.push({ text: `Industries: ${p.target_industries}`, from: "Settings" });
  if (has(p.target_markets)) icpHave.push({ text: `Markets: ${p.target_markets}`, from: "Settings" });
  if (icpOffers) icpHave.push({ text: `${plural(icpOffers, "offer")} name who it's for`, from: "Offers" });
  if (count("ideal_client")) icpHave.push({ text: plural(count("ideal_client"), "ideal-client fact"), from: "Facts" });
  e.push({ key: "ideal_client", label: "Ideal client", status: level((has(p.target_industries) ? 1 : 0) + (has(p.target_markets) ? 1 : 0) + (icpOffers ? 1 : 0) + count("ideal_client") * 2, 2), have: icpHave, fix: { kind: "fact", section: "ideal_client" }, fixLabel: "Add a fact" });

  const dqOffers = offers.filter((o) => has(o.fields.disqualifiers)).length;
  const dqHave: Essential["have"] = [];
  if (dqOffers) dqHave.push({ text: `${plural(dqOffers, "offer")} with disqualifiers`, from: "Offers" });
  if (count("disqualifiers")) dqHave.push({ text: plural(count("disqualifiers"), "disqualifier"), from: "Facts" });
  e.push({ key: "disqualifiers", label: "Disqualifiers", status: level(dqOffers + count("disqualifiers"), 2), have: dqHave, fix: { kind: "fact", section: "disqualifiers" }, fixLabel: "Add a fact" });

  const results = offers.reduce((n, o) => n + (Array.isArray(o.fields.results) ? o.fields.results.length : 0), 0);
  const proofHave: Essential["have"] = [];
  if (input.proofCount) proofHave.push({ text: plural(input.proofCount, "proof item"), from: "Proof library" });
  if (results) proofHave.push({ text: plural(results, "offer result"), from: "Offers" });
  if (count("proof")) proofHave.push({ text: plural(count("proof"), "proof fact"), from: "Facts" });
  e.push({ key: "proof", label: "Proof", status: level(input.proofCount + results + count("proof"), 2), have: proofHave, fix: { kind: "proof" }, fixLabel: "Open Proof library" });

  const toneOffers = offers.filter((o) => has(o.fields.tone)).length;
  const voiceHave: Essential["have"] = [];
  if (has(p.outreach_tone)) voiceHave.push({ text: `Tone: ${p.outreach_tone}`, from: "Settings" });
  if (toneOffers) voiceHave.push({ text: `${plural(toneOffers, "offer")} with brand voice`, from: "Offers" });
  if (count("voice", "tone")) voiceHave.push({ text: plural(count("voice", "tone"), "voice example or rule"), from: "Facts" });
  e.push({ key: "voice", label: "Voice", status: count("voice") >= 1 && (has(p.outreach_tone) || toneOffers || count("voice", "tone") >= 2) ? "good" : has(p.outreach_tone) || toneOffers || count("voice", "tone") ? "partial" : "missing", have: voiceHave, fix: { kind: "fact", section: "voice" }, fixLabel: "Add an example" });

  const faq = count("faq"), obj = count("objections"), proc = count("sales_process");
  const salesHave: Essential["have"] = [];
  if (faq) salesHave.push({ text: plural(faq, "FAQ"), from: "Facts" });
  if (obj) salesHave.push({ text: plural(obj, "objection"), from: "Facts" });
  if (proc) salesHave.push({ text: plural(proc, "sales-process fact"), from: "Facts" });
  e.push({ key: "sales", label: "Sales FAQs & objections", status: faq >= 1 && obj >= 1 && faq + obj + proc >= 3 ? "good" : faq + obj + proc ? "partial" : "missing", have: salesHave, fix: { kind: "fact", section: faq ? "objections" : "faq" }, fixLabel: faq ? "Add an objection" : "Add a FAQ" });

  const dnc = count("do_not_contact"), appr = count("approvals");
  const rulesHave: Essential["have"] = [];
  if (dnc) rulesHave.push({ text: plural(dnc, "do-not-contact rule"), from: "Facts" });
  if (appr) rulesHave.push({ text: plural(appr, "approval rule"), from: "Facts" });
  e.push({ key: "rules", label: "Rules", status: dnc && appr ? "good" : dnc || appr ? "partial" : "missing", have: rulesHave, fix: { kind: "fact", section: dnc ? "approvals" : "do_not_contact" }, fixLabel: dnc ? "Add an approval rule" : "Add a do-not-contact rule" });

  const pts = e.reduce((n, x) => n + (x.status === "good" ? 1 : x.status === "partial" ? 0.5 : 0), 0);
  return { score: Math.round((pts / e.length) * 100), essentials: e };
}

// ------------------------------------------------------------------ websites

export function registrableDomain(host: string): string | null {
  const d = getDomain(host.toLowerCase().replace(/\.$/, ""), { allowPrivateDomains: true });
  return d || null;
}
/** True when both URLs share one registrable domain (www.example.co.uk ≡ blog.example.co.uk). */
export function sameSite(a: string | URL, b: string | URL): boolean {
  try {
    const x = registrableDomain(new URL(a.toString()).hostname), y = registrableDomain(new URL(b.toString()).hostname);
    return Boolean(x && y && x === y);
  } catch { return false; }
}

// ------------------------------------------------------------------ ask

export const NOT_IN_KNOWLEDGE = "That's not in your knowledge yet.";
export type Material = { n: number; kind: "fact" | "chunk"; id: string; title: string; text: string; source_id: string | null };

/** Facts relevant to the question by keyword overlap, best first. */
export function rankFacts<T extends { label: string; value: string }>(question: string, facts: T[], max = 12): T[] {
  const q = keywords(question);
  if (!q.length) return [];
  return facts
    .map((f) => { const k = new Set(keywords(`${f.label} ${f.value}`)); return { f, s: q.filter((w) => k.has(w) || [...k].some((x) => x.length > 3 && w.length > 3 && (x.startsWith(w.slice(0, 4)) || w.startsWith(x.slice(0, 4))))).length }; })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map((x) => x.f);
}

/** Keeps only citation numbers that exist in the material; an answer with none is not covered. */
export function parseCitations(answer: string, material: Material[]): number[] {
  const valid = new Set(material.map((m) => m.n));
  const out: number[] = [];
  for (const m of answer.matchAll(/\[(\d{1,2})\]/g)) { const n = Number(m[1]); if (valid.has(n) && !out.includes(n)) out.push(n); }
  return out;
}
/** Removes citation markers pointing at material that was never supplied. */
export function stripUnknownCitations(answer: string, material: Material[]): string {
  const valid = new Set(material.map((m) => m.n));
  return answer.replace(/\[(\d{1,2})\]/g, (all, n) => (valid.has(Number(n)) ? all : "")).replace(/\s{2,}/g, " ").trim();
}

