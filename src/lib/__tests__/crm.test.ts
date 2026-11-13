import { describe, expect, it } from "vitest";
import { csvCell, csvDuplicateAction, dedupeImport, guessMapping, importKey, mapRows, meetingIcs, parseCsv, stageStats, toCsv } from "../crm";

describe("csv", () => {
  it("round-trips quotes, commas and newlines", () => {
    const csv = toCsv(["a", "b"], [['He said "hi", ok', "line1\nline2"]]);
    expect(parseCsv(csv)).toEqual([["a", "b"], ['He said "hi", ok', "line1\nline2"]]);
  });
  it("neutralises formula injection", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
  });
  it("strips BOM and blank lines", () => {
    expect(parseCsv("\uFEFFx,y\r\n\r\n1,2\r\n")).toEqual([["x", "y"], ["1", "2"]]);
  });
});

describe("import mapping", () => {
  const [h, ...rows] = parseCsv("Company,Website,Stage,Email,Deal value\nAcme,https://acme.com,Contacted,bad,1,000\nNoName,,,,\n,x.com,,,");
  const m = guessMapping(h!);
  it("guesses common headers", () => {
    expect(m.business_name).toBe(0);
    expect(m.contact_email).toBe(3);
  });
  it("validates rows without inventing data", () => {
    const { rows: out, issues } = mapRows(rows, m);
    expect(out[0]!.contact_email).toBeUndefined();
    expect(out[0]!.status).toBe("Contacted");
    expect(issues.some((i) => i.message.includes("Missing business name"))).toBe(true);
  });
  it("rejects unknown stages", () => {
    const { rows: out } = mapRows([["A", "", "Dreaming"]], { business_name: 0, status: 2 });
    expect(out[0]!.status).toBeUndefined();
  });
});

describe("dedupe / idempotency keys", () => {
  it("prefers id, then domain, then name+city", () => {
    expect(importKey({ rover_id: "6F1C2E3A-0000-4000-8000-000000000000" })).toMatch(/^id:6f1c/);
    expect(importKey({ website: "https://www.acme.com/about" })).toBe(importKey({ website: "acme.com" }));
    expect(importKey({ business_name: "Acme Ltd", city: "Leeds" })).toMatch(/^n:/);
  });
  it("same file twice collapses to one row each", () => {
    const rows = [{ business_name: "Acme", website: "acme.com" }, { business_name: "Acme", website: "https://acme.com", city: "Leeds" }];
    const r = dedupeImport([...rows, ...rows]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.city).toBe("Leeds");
    expect(r.duplicates).toBe(3);
  });
  it("supports skip, merge and create choices for each existing-account match", () => {
    const decisions = { "d:acme.com": "skip", "d:beta.com": "create" } as const;
    expect(csvDuplicateAction(decisions, "d:acme.com")).toBe("skip");
    expect(csvDuplicateAction(decisions, "d:beta.com")).toBe("create");
    expect(csvDuplicateAction(decisions, "d:other.com")).toBe("merge");
  });
});

describe("stage analytics", () => {
  it("counts, converts and ages", () => {
    const now = Date.parse("2026-10-14T00:00:00Z");
    const s = stageStats([
      { status: "New", created_at: "2026-10-04T00:00:00Z" },
      { status: "Contacted", created_at: "2026-10-01T00:00:00Z", stage_changed_at: "2026-10-12T00:00:00Z" },
      { status: "Lost", created_at: "2026-10-01T00:00:00Z" },
    ], now);
    expect(s[0]).toMatchObject({ stage: "New", count: 1, conversion: 50, avgDays: 10 });
    expect(s.find((x) => x.stage === "Contacted")).toMatchObject({ count: 1, avgDays: 2 });
  });
});

describe("meeting ics", () => {
  it("escapes text and sets end time", () => {
    const ics = meetingIcs({ title: "Call, Acme", start: new Date("2026-10-20T10:00:00Z"), minutes: 30, uid: "x" });
    expect(ics).toContain("SUMMARY:Call\\, Acme");
    expect(ics).toContain("DTEND:20261020T103000Z");
  });
});
