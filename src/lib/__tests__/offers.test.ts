import { describe, expect, it } from "vitest";
import { cleanFields, completion, filterRecommendations, offersInScope, OFFER_TEMPLATES } from "../offers";

const offers = [
  { title: "Local SEO", status: "confirmed", workspace_id: null },
  { title: "Brand design", status: "draft", workspace_id: null },
  { title: "Client A video", status: "confirmed", workspace_id: "A" },
  { title: "Client B ads", status: "confirmed", workspace_id: "B" },
];

describe("offer scope", () => {
  it("company prospects see only confirmed company offers", () => {
    expect(offersInScope(offers, null).map((o) => o.title)).toEqual(["Local SEO"]);
  });
  it("client A never sees client B offers", () => {
    const t = offersInScope(offers, "A").map((o) => o.title);
    expect(t).toEqual(["Local SEO", "Client A video"]);
    expect(t).not.toContain("Client B ads");
  });
  it("drafts (e.g. from templates) are never used", () => {
    expect(offersInScope(offers, "A").some((o) => o.status === "draft")).toBe(false);
  });
});

describe("recommendations", () => {
  it("keeps only offered services and lists the rest as outside ideas", () => {
    const r = filterRecommendations([{ service: "local seo" }, { service: "Paid ads" }], ["Local SEO"]);
    expect(r.kept.map((k) => k.service)).toEqual(["Local SEO"]);
    expect(r.outside).toEqual(["Paid ads"]);
  });
  it("recommends nothing with no confirmed offers", () => {
    expect(filterRecommendations([{ service: "SEO" }], []).kept).toEqual([]);
  });
});

describe("fields", () => {
  it("drops non-https proof and unknown keys", () => {
    const f = cleanFields({ proof_url: "http://x.com", evil: "x", results: [{ text: "Won", proof_url: "javascript:1" }] });
    expect(f.proof_url).toBeUndefined();
    expect((f as Record<string, unknown>)["evil"]).toBeUndefined();
    expect(f.results).toEqual([{ text: "Won" }]);
  });
  it("completion grows as fields are filled", () => {
    expect(completion("", {})).toBe(0);
    expect(completion("X", OFFER_TEMPLATES[0]!.fields)).toBeGreaterThan(completion("X", {}));
  });
});
