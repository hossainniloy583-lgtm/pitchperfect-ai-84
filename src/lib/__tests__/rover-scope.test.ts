import { describe, expect, it } from "vitest";
import { applyScope, roleAllows, scopedInsertValues, scopeInput } from "../rover-scope";

// Agency A1 scope rules: members create/edit, managers+ delete and move, guests nothing; personal = today's behaviour.
describe("rover scope rules", () => {
  it("role matrix", () => {
    const m = (r: string | null) => (["read", "create", "edit", "delete", "move"] as const).map((a) => roleAllows(r, a));
    expect(m("owner")).toEqual([true, true, true, true, true]);
    expect(m("admin")).toEqual([true, true, true, true, true]);
    expect(m("manager")).toEqual([true, true, true, true, true]);
    expect(m("member")).toEqual([true, true, true, false, false]);
    expect(m("guest")).toEqual([false, false, false, false, false]);
    expect(m(null)).toEqual([false, false, false, false, false]);
  });
  it("owner columns: personal rows never carry an org; client rows always carry both org and space", () => {
    expect(scopedInsertValues({ kind: "personal" }, "u1")).toEqual({ user_id: "u1", org_id: null, space_id: null });
    expect(scopedInsertValues({ kind: "client", orgId: "o", spaceId: "s" }, "u1")).toEqual({ user_id: "u1", org_id: "o", space_id: "s" });
  });
  it("filters: personal = own + no org; client = that org and space, regardless of creator", () => {
    const calls: unknown[][] = [];
    const q = { eq: (...a: unknown[]) => (calls.push(["eq", ...a]), q), is: (...a: unknown[]) => (calls.push(["is", ...a]), q) };
    applyScope(q, { kind: "personal" }, "u1");
    expect(calls).toEqual([["eq", "user_id", "u1"], ["is", "org_id", null]]);
    calls.length = 0;
    applyScope(q, { kind: "client", orgId: "o", spaceId: "s" }, "u1");
    expect(calls).toEqual([["eq", "org_id", "o"], ["eq", "space_id", "s"]]);
  });
  it("scope input: absent or null = personal; both ids required as UUIDs", () => {
    expect(scopeInput.parse(undefined)).toBeUndefined();
    expect(scopeInput.parse(null)).toBeNull();
    expect(() => scopeInput.parse({ orgId: "x", spaceId: "y" })).toThrow();
    expect(() => scopeInput.parse({ orgId: crypto.randomUUID() })).toThrow();
  });
});
