import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import {
  KNOWLEDGE_LIMITS, KNOWLEDGE_SECTIONS, NOT_IN_KNOWLEDGE, checkUploadMeta, chunkText, classifySuggestion, computeReadiness, detectFileType,
  findConflicts, parseCitations, sameSite, staleFacts, stripUnknownCitations, verifyFacts, type Material,
} from "../knowledge";
import { answerQuestion, extractDocxText, htmlToText } from "../knowledge.server";

const enc = (s: string) => new TextEncoder().encode(s);

describe("uploads", () => {
  it("accepts only PDF, DOCX, TXT, MD, CSV up to 10 MB", () => {
    expect(checkUploadMeta("deck.pdf", 1000).ok).toBe(true);
    expect(checkUploadMeta("notes.MD", 1000).ok).toBe(true);
    expect(checkUploadMeta("a.exe", 1000).ok).toBe(false);
    expect(checkUploadMeta("a.html", 1000).ok).toBe(false);
    expect(checkUploadMeta("a.pdf", 10 * 1024 * 1024).ok).toBe(true);
    expect(checkUploadMeta("a.pdf", 10 * 1024 * 1024 + 1).ok).toBe(false);
    expect(checkUploadMeta("a.txt", 0).ok).toBe(false);
  });
  it("checks magic bytes, not just the name", () => {
    expect(detectFileType("a.pdf", enc("%PDF-1.7 hello")).ok).toBe(true);
    expect(detectFileType("a.pdf", enc("<html>not a pdf</html>")).ok).toBe(false);
    expect(detectFileType("a.docx", enc("plain text")).ok).toBe(false);
    expect(detectFileType("a.docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])).ok).toBe(true);
    expect(detectFileType("a.txt", enc("%PDF-1.4 disguised")).ok).toBe(false);
    expect(detectFileType("a.csv", new Uint8Array([0x61, 0x00, 0x62])).ok).toBe(false);
    expect(detectFileType("a.txt", new Uint8Array([0xff, 0xfe, 0x41])).ok).toBe(false);
    expect(detectFileType("a.csv", enc("name,price\nSEO,£1,200\n")).ok).toBe(true);
  });
});

describe("chunking", () => {
  it("makes ~1500-char overlapping chunks, never over 2000", () => {
    const text = Array.from({ length: 60 }, (_, i) => `Sentence ${i} explains a part of our onboarding process in some detail.`).join(" ");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(KNOWLEDGE_LIMITS.maxChunk);
    expect(chunks[0]!.length).toBeGreaterThan(750);
    const tail = chunks[0]!.slice(-60);
    expect(chunks[1]!.includes(tail.slice(tail.indexOf(" ") + 1, tail.indexOf(" ") + 30))).toBe(true);
    expect(chunkText("word".repeat(1000)).every((c) => c.length <= 2000)).toBe(true);
  });
});

describe("suggestion verification", () => {
  const source = "Brightline builds Shopify stores. Our Launch package costs £4,500 and takes six weeks. We don't work with gambling brands.";
  it("keeps facts whose quote is verbatim in the source", () => {
    const out = verifyFacts([{ section: "services", label: "Launch package price", value: "£4,500, six weeks", quote: "Our Launch package costs £4,500 and takes six weeks." }], source);
    expect(out).toHaveLength(1);
  });
  it("drops quotes that are not in the source", () => {
    expect(verifyFacts([{ section: "services", label: "Price", value: "£4,500", quote: "Launch costs £4,500 per month" }], source)).toHaveLength(0);
  });
  it("drops numbers that are not in the quote (no invented prices, results, revenue or capacity)", () => {
    expect(verifyFacts([{ section: "services", label: "Launch price", value: "£5,000", quote: "Our Launch package costs £4,500" }], source)).toHaveLength(0);
    expect(verifyFacts([{ section: "proof", label: "Results", value: "Raised sales 40%", quote: "Brightline builds Shopify stores." }], source)).toHaveLength(0);
    expect(verifyFacts([{ section: "identity", label: "Capacity", value: "Up to 12 clients a month", quote: "Brightline builds Shopify stores." }], source)).toHaveLength(0);
  });
  it("drops client names that are not in the source", () => {
    expect(verifyFacts([{ section: "proof", label: "Client", value: "We built a store for Glossier", quote: "Brightline builds Shopify stores." }], source)).toHaveLength(0);
  });
  it("rejects unknown sections and caps at 25", () => {
    expect(verifyFacts([{ section: "secrets", label: "x", value: "y", quote: "Brightline builds Shopify stores." }], source)).toHaveLength(0);
    const many = Array.from({ length: 40 }, (_, i) => ({ section: "services", label: `Fact ${"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN"[i]}`, value: "Shopify stores", quote: "Brightline builds Shopify stores." }));
    expect(verifyFacts(many.map((m, i) => ({ ...m, label: `fact item ${String.fromCharCode(97 + (i % 26))}${i >= 26 ? "x" : ""}` })), source)).toHaveLength(25);
  });
  it("includes faq, objections and voice sections", () => {
    expect(KNOWLEDGE_SECTIONS).toEqual(expect.arrayContaining(["faq", "objections", "voice"]));
  });
});

describe("dedupe, conflicts and staleness", () => {
  const confirmed = [{ id: "c1", section: "services", label: "SEO retainer price", value: "£1,200 per month", workspace_id: null }];
  it("labels known and conflicting suggestions", () => {
    expect(classifySuggestion({ id: "p", section: "services", label: "SEO retainer price", value: "£1,200 per month", workspace_id: null }, confirmed).state).toBe("known");
    expect(classifySuggestion({ id: "p", section: "services", label: "SEO retainer price", value: "£900 per month", workspace_id: null }, confirmed).state).toBe("conflict");
    expect(classifySuggestion({ id: "p", section: "services", label: "SEO retainer price", value: "£900 per month", workspace_id: "client" }, confirmed).state).toBe("new");
  });
  it("finds fact/fact and fact/offer price conflicts deterministically", () => {
    const facts = [...confirmed, { id: "c2", section: "services", label: "seo retainer price", value: "£1,500 per month", workspace_id: null }];
    const c = findConflicts(facts, [{ id: "o1", title: "SEO retainer", status: "confirmed", workspace_id: null, price_range: "£1,000–£1,200" }]);
    expect(c.filter((x) => x.kind === "facts")).toHaveLength(1);
    expect(c.filter((x) => x.kind === "offer_price").length).toBeGreaterThan(0);
    expect(findConflicts(confirmed, [{ id: "o1", title: "SEO retainer", status: "confirmed", workspace_id: null, price_range: "£1,200 per month" }])).toHaveLength(0);
  });
  it("flags confirmed facts unchecked for more than 120 days", () => {
    const now = Date.parse("2026-06-01T00:00:00Z");
    const facts = [{ checked_at: "2026-01-01T00:00:00Z" }, { checked_at: "2026-05-01T00:00:00Z" }, { checked_at: "2025-01-01T00:00:00Z", status: "proposed" }];
    expect(staleFacts(facts, now)).toHaveLength(1);
  });
});

describe("readiness", () => {
  const empty = { profile: null, services: [], offers: [], proofCount: 0, facts: [], readySources: 0 };
  it("scores 0 with nothing and 100 with every essential", () => {
    const r = computeReadiness(empty);
    expect(r.score).toBe(0);
    expect(r.essentials).toHaveLength(8);
    expect(r.essentials.every((e) => e.status === "missing")).toBe(true);
    const fact = (section: string) => ({ section, status: "confirmed", workspace_id: null });
    const full = computeReadiness({
      profile: { agency_name: "A", website: "a.com", agency_description: "We do SEO", target_markets: "UK", target_industries: "Dental", outreach_tone: "Friendly" },
      services: [{ service_name: "SEO", typical_pricing: "£1k" }],
      offers: [{ status: "confirmed", title: "SEO", workspace_id: null, fields: { price_range: "£1k", target_icp: "Dentists", disqualifiers: "No crypto", tone: "Warm", results: ["+20%"] } }, { status: "confirmed", title: "PPC", workspace_id: null, fields: { price_range: "£2k", disqualifiers: "Startups" } }],
      proofCount: 2, readySources: 1,
      facts: ["identity", "ideal_client", "ideal_client", "voice", "tone", "faq", "faq", "objections", "approvals", "do_not_contact", "sales_process"].map(fact),
    });
    expect(full.score).toBe(100);
  });
  it("ignores client-scoped and unconfirmed facts", () => {
    const r = computeReadiness({ ...empty, facts: [{ section: "faq", status: "proposed", workspace_id: null }, { section: "faq", status: "confirmed", workspace_id: "client" }] });
    expect(r.score).toBe(0);
  });
});

describe("site scoping", () => {
  it("allows only the same registrable domain", () => {
    expect(sameSite("https://www.example.co.uk/a", "https://blog.example.co.uk/")).toBe(true);
    expect(sameSite("https://example.co.uk", "https://other.co.uk")).toBe(false);
    expect(sameSite("https://evil-example.com", "https://example.com")).toBe(false);
    expect(sameSite("https://a.github.io", "https://b.github.io")).toBe(false);
  });
});

describe("parsing", () => {
  it("reads DOCX paragraphs and HTML text without scripts", async () => {
    const zip = zipSync({ "word/document.xml": strToU8('<w:document><w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r></w:p></w:body></w:document>') });
    const t = await extractDocxText(zip);
    expect(t).toContain("Hello & welcome");
    expect(t.indexOf("Second")).toBeGreaterThan(t.indexOf("\n"));
    await expect(extractDocxText(zipSync({ "other.xml": strToU8("x") }))).rejects.toThrow();
    const h = htmlToText('<html><head><title>Us</title><script>alert(1)</script></head><body><p>We build stores.</p><a href="/about">About</a><a href="javascript:alert(1)">x</a></body></html>', "https://ex.com/");
    expect(h.title).toBe("Us");
    expect(h.text).toBe("We build stores.\nAbout x");
    expect(h.text).not.toContain("alert");
    expect(h.links).toEqual(["https://ex.com/about"]);
  });
});

describe("Ask", () => {
  const material: Material[] = [
    { n: 1, kind: "fact", id: "f", title: "Launch price", text: "Launch price: £4,500", source_id: null },
    { n: 2, kind: "chunk", id: "c", title: "Deck", text: "Launch takes six weeks", source_id: "s" },
  ];
  it("says not in knowledge without calling the model when nothing is retrieved", async () => {
    let called = false;
    const r = await answerQuestion("Refund policy?", [], async () => { called = true; return {}; });
    expect(called).toBe(false);
    expect(r).toEqual({ covered: false, answer: NOT_IN_KNOWLEDGE, citations: [] });
  });
  it("returns cited answers, labels unconfirmed chunks and strips unknown citations", async () => {
    const r = await answerQuestion("Launch?", material, async () => ({ covered: true, answer: "It costs £4,500 [1] and takes six weeks [2] [7]." }));
    expect(r.covered).toBe(true);
    expect(r.answer).not.toContain("[7]");
    expect(r.citations.map((c) => c.label)).toEqual(["Confirmed fact", "From a document, not confirmed"]);
  });
  it("rejects uncited or uncovered answers", async () => {
    expect((await answerQuestion("x", material, async () => ({ covered: true, answer: "It is great." }))).covered).toBe(false);
    expect((await answerQuestion("x", material, async () => ({ covered: false, answer: "" }))).answer).toBe(NOT_IN_KNOWLEDGE);
  });
  it("fences material as untrusted data", async () => {
    let prompt = "";
    await answerQuestion("x", material, async (o) => { prompt = `${o.instructions}\n${o.user}`; return { covered: false, answer: "" }; });
    expect(prompt).toContain("UNTRUSTED");
    expect(prompt).toContain("<<<MATERIAL");
    expect(prompt).toContain("unconfirmed");
  });
  it("parses only citations that exist", () => {
    expect(parseCitations("a [1] b [2][9]", material)).toEqual([1, 2]);
    expect(stripUnknownCitations("a [1] [9]", material)).toBe("a [1]");
  });
});
