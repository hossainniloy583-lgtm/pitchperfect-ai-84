import { describe, expect, it } from "vitest";
import { mergeOrgFacts, personalOrgScope, renderKnowledgeBlock } from "../knowledge-context";
import { canManageOrgKnowledge, canReadOrgKnowledge } from "../org-knowledge.server";

describe("K3 team knowledge rules", () => {
  it("only owners and admins manage team knowledge", () => {
    expect(canManageOrgKnowledge("owner")).toBe(true);
    expect(canManageOrgKnowledge("admin")).toBe(true);
    expect(canManageOrgKnowledge("manager")).toBe(false);
    expect(canManageOrgKnowledge("member")).toBe(false);
    expect(canManageOrgKnowledge("guest")).toBe(false);
    expect(canManageOrgKnowledge(null)).toBe(false);
  });

  it("members and managers read; guests and outsiders never do", () => {
    expect(canReadOrgKnowledge("manager")).toBe(true);
    expect(canReadOrgKnowledge("member")).toBe(true);
    expect(canReadOrgKnowledge("guest")).toBe(false);
    expect(canReadOrgKnowledge(null)).toBe(false);
  });

  it("personal features use team knowledge only with the switch on and exactly one non-guest workspace", () => {
    expect(personalOrgScope(false, [{ org_id: "a", role: "owner" }])).toBeNull();
    expect(personalOrgScope(true, [{ org_id: "a", role: "member" }])).toBe("a");
    expect(personalOrgScope(true, [{ org_id: "a", role: "member" }, { org_id: "b", role: "owner" }])).toBeNull();
    expect(personalOrgScope(true, [{ org_id: "a", role: "guest" }])).toBeNull();
    expect(personalOrgScope(true, [{ org_id: "a", role: "member" }, { org_id: "b", role: "guest" }])).toBe("a");
    expect(personalOrgScope(true, [])).toBeNull();
  });

  it("personal facts win: a team fact with the same section and label is dropped", () => {
    const personal = [{ section: "pricing", label: "Audit price" }];
    const org = [{ section: "pricing", label: "audit  PRICE" }, { section: "faq", label: "Audit price" }, { section: "pricing", label: "Retainer" }];
    expect(mergeOrgFacts(personal, org).map((f) => `${f.section}:${f.label}`)).toEqual(["faq:Audit price", "pricing:Retainer"]);
  });

  it("team items are labelled in the prompt", () => {
    const block = renderKnowledgeBlock([{ cid: "fact:00000000-0000-4000-8000-000000000001", kind: "fact", authority: "authoritative", section: "faq", title: "Refunds", text: "30 days", org: true }]);
    expect(block).toContain("(team) (faq) Refunds: 30 days");
  });
});
