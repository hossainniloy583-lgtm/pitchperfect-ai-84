import { describe, expect, it } from "vitest";
import { CHAT_LIMITS, canReadChannel, canonicalDm, cleanMessage, validateFile, filePathMatches, validateMentions } from "../chat";

describe("workspace chat rules", () => {
  for (const role of ["owner", "admin", "manager", "member", "guest"] as const) {
    for (const kind of ["public", "private", "dm", "group_dm"] as const) {
      it(`${role} ${kind} visibility requires the correct scope`, () => {
        const input = { role, kind, orgMember: true, channelMember: false, inClientSpace: false };
        expect(canReadChannel(input)).toBe(kind === "public" && role !== "guest");
        expect(canReadChannel({ ...input, channelMember: true, inClientSpace: true })).toBe(true);
        expect(canReadChannel({ ...input, orgMember: false, channelMember: true, inClientSpace: true })).toBe(false);
      });
    }
  }
  it("canonical pair is order-independent and rejects invalid group sizes", () => {
    expect(canonicalDm(["b", "a", "a"])).toBe("a:b");
    expect(() => canonicalDm(["a"])).toThrow();
    expect(canonicalDm(Array.from({ length: 8 }, (_, i) => String(i))).split(":")).toHaveLength(8);
    expect(() => canonicalDm(Array.from({ length: 9 }, (_, i) => String(i)))).toThrow();
  });
  it("strips HTML and control characters while preserving line breaks", () => {
    expect(cleanMessage(" <b>Hello</b>\u0000\u0007\u009f\nworld ")).toBe("Hello\nworld");
    expect(() => cleanMessage("<b></b>")).toThrow();
    expect(() => cleanMessage("a".repeat(8001))).toThrow();
  });
  it("mentions only channel members and restricts large whole-channel notifications", () => {
    expect(() => validateMentions(["foreign"], ["a"], "Hello", true)).toThrow();
    const members = Array.from({ length: 51 }, (_, i) => String(i));
    expect(() => validateMentions([], members, "@here", false)).toThrow();
    expect(validateMentions(["0", "0"], members, "@channel", true)).toEqual(["0"]);
  });
  it("enforces exact rate quotas and signed URL expiry", () => {
    expect(CHAT_LIMITS.messages).toBe(20); expect(CHAT_LIMITS.reactions).toBe(60);
    expect(CHAT_LIMITS.uploads).toBe(30); expect(CHAT_LIMITS.signedUrlSeconds).toBe(600);
  });
  it("binds file paths and rejects unsafe types, MIME mismatches and oversize files", () => {
    expect(validateFile("proof.pdf", "application/pdf", 25 * 1024 * 1024)).toBe("proof.pdf");
    for (const name of ["x.exe", "x.html", "x.svg"]) expect(() => validateFile(name, "text/plain", 1)).toThrow();
    expect(() => validateFile("x.png", "application/pdf", 1)).toThrow();
    expect(() => validateFile("x.pdf", "application/pdf", 26214401)).toThrow();
    const path = "org/channel/12345678-1234-1234-1234-123456789abc-proof.pdf";
    expect(filePathMatches(path, "org", "channel")).toBe(true);
    expect(filePathMatches(path, "foreign", "channel")).toBe(false);
    expect(filePathMatches(`${path}/other`, "org", "channel")).toBe(false);
  });
});