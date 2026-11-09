import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { KNOWLEDGE_LIMITS, docPlainText, orgFilePath, orgSourceMode } from "../knowledge";
import { pendingPreview } from "../org-knowledge.server";

const sql = readFileSync(`${process.cwd()}/drizzle/migrations/0061_knowledge_team_sources_and_task_receipts.sql`, "utf8").replace(/--[^\n]*/g, "").toLowerCase();

describe("team library sources", () => {
  it("owners and admins add directly", () => {
    expect(orgSourceMode("owner")).toBe("add");
    expect(orgSourceMode("admin")).toBe("add");
  });
  it("managers and members can only suggest", () => {
    expect(orgSourceMode("manager")).toBe("suggest");
    expect(orgSourceMode("member")).toBe("suggest");
  });
  it("guests and non-members get neither", () => {
    expect(orgSourceMode("guest")).toBeNull();
    expect(orgSourceMode(null)).toBeNull();
  });
  it("team quotas are 300 sources and 200 MB per workspace", () => {
    expect(KNOWLEDGE_LIMITS.orgMaxSources).toBe(300);
    expect(KNOWLEDGE_LIMITS.orgMaxTotalBytes).toBe(200 * 1024 * 1024);
  });
  it("team files live at org/{org_id}/{source_id}", () => {
    expect(orgFilePath("o1", "s1")).toBe("org/o1/s1");
  });
  it("a reviewer sees at most 300 characters of a suggested paste", () => {
    expect(pendingPreview({ text: "x".repeat(1000) })).toHaveLength(300);
    expect(pendingPreview({ urls: ["https://a.example", 5, "https://a.example/b"] })).toBe("https://a.example\nhttps://a.example/b");
    expect(pendingPreview({ uploaded: true })).toBeNull();
  });
  it("workspace doc snapshots keep paragraph breaks", () => {
    expect(docPlainText({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }, { type: "paragraph", content: [{ type: "text", text: "Two" }] }] })).toBe("One\n\nTwo\n\n");
  });
});

describe("0061 SQL contract", () => {
  it("the org quota function is service-only", () => {
    expect(sql).toContain("revoke all on function public.knowledge_reserve_org_source(uuid, uuid, uuid, text, text, bigint, text, text, text, jsonb, integer, bigint) from public, anon, authenticated");
    expect(sql).toContain("grant execute on function public.knowledge_reserve_org_source(uuid, uuid, uuid, text, text, bigint, text, text, text, jsonb, integer, bigint) to service_role");
    expect(sql).toContain("pg_advisory_xact_lock(hashtext('knowledge_org_quota:' || _org::text))");
  });
  it("proposed sources and their files are visible only to owners/admins and the suggester", () => {
    expect(sql.match(/status not in \('proposed', 'rejected'\) or public\.org_knowledge_admin\((s\.)?org_id\) or (s\.)?created_by = auth\.uid\(\)/g)).toHaveLength(2);
  });
  it("only agent comments can carry knowledge receipts, and ids are validated", () => {
    expect(sql).toContain("check (public.knowledge_ids_valid(used_knowledge) and (agent_id is not null or used_knowledge = '{}'::text[]))");
  });
  it("the agent runner keeps refusing done statuses and cross-org writes", () => {
    expect(sql).toContain("if st.category='done' then raise exception 'moving to done needs human approval'");
    expect(sql).toContain("t.org_id<>a.org_id or t.space_id<>a.space_id");
    expect(sql).toContain("revoke all on function public.agent_task_command(uuid,text,jsonb) from public, anon, authenticated");
  });
});
