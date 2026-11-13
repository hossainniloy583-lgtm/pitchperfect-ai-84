import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clientsNeedingYou, formatBrief } from "../connect";
import { accountCacheKey, scopedQueryKeyHash } from "../account-current";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", ORG = "33333333-3333-4333-8333-333333333333";

describe("clients needing you", () => {
  it("drops clients with nothing waiting and sorts by total", () => {
    const out = clientsNeedingYou([{ id: "a", name: "Acme" }, { id: "b", name: "Beta" }, { id: "c", name: "Calm" }], new Map([["a", 1], ["b", 3]]), new Map([["a", 1]]));
    expect(out).toEqual([{ name: "Beta", followUps: 3, approvals: 0 }, { name: "Acme", followUps: 1, approvals: 1 }]);
  });
  it("the brief lists counts only, and omits the section when no client needs anything", () => {
    const base = { date: "2031-01-15", dueToday: [], overdue: [], unreadMentions: 0, nextSteps: [], approvals: 0 };
    expect(formatBrief({ ...base, clients: [] })).not.toContain("Clients needing you");
    const body = formatBrief({ ...base, clients: [{ name: "Acme *Co*", followUps: 2, approvals: 1 }] });
    expect(body).toContain("**Clients needing you**");
    expect(body).toContain("Acme \\*Co\\*: 2 follow-ups due, 1 approval");
  });
});

describe("account cache keys", () => {
  it("the same query in two accounts never shares a cache entry", () => {
    const a = scopedQueryKeyHash(["prospects"], accountCacheKey({ orgId: ORG, spaceId: A }));
    const b = scopedQueryKeyHash(["prospects"], accountCacheKey({ orgId: ORG, spaceId: B }));
    const p = scopedQueryKeyHash(["prospects"], accountCacheKey(null));
    expect(new Set([a, b, p]).size).toBe(3);
    expect(accountCacheKey(null)).toBe("personal");
    expect(accountCacheKey({ orgId: ORG, spaceId: A })).toBe(`client:${A}`);
  });
});

describe("CSV import/export by account", () => {
  const src = readFileSync("src/lib/crm.functions.ts", "utf8");
  const exp = src.slice(src.indexOf("export const exportPipelineCsv"), src.indexOf("const rowSchema"));
  const imp = src.slice(src.indexOf("export const importPipelineCsv"));
  it("export reads the current account through the scope helper, not Personal only", () => {
    expect(exp).toMatch(/resolveScope\(context, undefined, "read"\)/);
    expect(exp).not.toMatch(/is\("org_id", null\)/);
  });
  it("import matches and writes only inside the current account and needs create rights", () => {
    expect(imp).toMatch(/resolveScope\(context, undefined, data\.dryRun \? "read" : "create"\)/);
    expect(imp).not.toMatch(/user_id: context\.userId/); // every insert takes scopedInsertValues
    expect(imp).not.toMatch(/upsert\(/); // an existing client deal keeps its creator
    expect(imp).toMatch(/csvDuplicateAction\(decisions, item\.key\)/);
    expect(imp).toMatch(/Only owners, admins and managers can create a separate client duplicate/);
  });
});
