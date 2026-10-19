import { describe, expect, it } from "vitest";
import { inviteExpiresAt, mayInvite, validateInviteSpaces } from "../workspaces";

describe("workspace access", () => {
  it("invitations last exactly seven days", () => {
    expect(inviteExpiresAt(new Date("2026-10-18T03:16:00Z")).toISOString()).toBe(
      "2026-10-25T03:16:00.000Z",
    );
  });
  it("guests cannot join two client spaces", () => {
    expect(() =>
      validateInviteSpaces("guest", [
        { id: "a", kind: "client" },
        { id: "b", kind: "client" },
      ]),
    ).toThrow();
  });
  it("guests cannot join a team space", () => {
    expect(() => validateInviteSpaces("guest", [{ id: "a", kind: "team" }])).toThrow();
  });
  it("guests may join exactly one client space", () => {
    expect(() => validateInviteSpaces("guest", [{ id: "a", kind: "client" }])).not.toThrow();
  });
  it("managers cannot invite admins or managers", () => {
    expect(mayInvite("manager", "admin")).toBe(false);
    expect(mayInvite("manager", "manager")).toBe(false);
    expect(mayInvite("manager", "member")).toBe(true);
  });
  it("members and guests cannot invite", () => {
    expect(mayInvite("member", "guest")).toBe(false);
    expect(mayInvite("guest", "member")).toBe(false);
  });
});
