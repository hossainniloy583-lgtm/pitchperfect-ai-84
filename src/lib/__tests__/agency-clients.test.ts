import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canArchiveClient, canCreateClient, canEditAgencyBranding, cleanMoveSelection, detectImageType, MOVE_PICKER_LIMIT, resolveReportBranding, showWorkspaceRoverTab, validLogoPath, validateLogoMeta } from "../agency-clients";
import { usedClientCitations } from "../agency-rover.server";

const org = crypto.randomUUID(), space = crypto.randomUUID(), file = crypto.randomUUID();
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

describe("Agency A1c client rules", () => {
  it("create/settings/assignment is manager+, archive and agency branding are owner/admin only", () => {
    for (const [role, manage, archive] of [["owner", true, true], ["admin", true, true], ["manager", true, false], ["member", false, false], ["guest", false, false]] as const) {
      expect({ role, create: canCreateClient(role), archive: canArchiveClient(role), branding: canEditAgencyBranding(role) }).toEqual({ role, create: manage, archive, branding: archive });
    }
  });

  it("logo metadata allows only matching PNG/JPEG/WebP images up to 2 MB", () => {
    expect(validateLogoMeta({ name: "logo.png", type: "image/png", size: 100 })).toBeNull();
    expect(validateLogoMeta({ name: "logo.jpeg", type: "image/jpeg", size: 2 * 1024 * 1024 })).toBeNull();
    expect(validateLogoMeta({ name: "logo.svg", type: "image/svg+xml", size: 100 })).toMatch(/PNG/);
    expect(validateLogoMeta({ name: "logo.png", type: "image/jpeg", size: 100 })).toMatch(/PNG/);
    expect(validateLogoMeta({ name: "logo.png", type: "image/png", size: 2 * 1024 * 1024 + 1 })).toMatch(/2 MB/);
    expect(validateLogoMeta({ name: "logo.png", type: "image/png", size: 0 })).toMatch(/non-empty/);
  });

  it("logo bytes and org/space paths are verified", () => {
    expect(detectImageType(png)).toBe("image/png");
    expect(detectImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe("image/jpeg");
    expect(detectImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(validLogoPath(`org/${org}/client-logos/${space}/${file}.png`, org, space)).toBe(true);
    expect(validLogoPath(`org/${org}/agency-logo/${file}.webp`, org)).toBe(true);
    expect(validLogoPath(`org/${org}/client-logos/${crypto.randomUUID()}/${file}.png`, org, space)).toBe(false);
    expect(validLogoPath(`org/${org}/agency-logo/${file}.svg`, org)).toBe(false);
  });

  it("move selection deduplicates and enforces the exact 500 prospect cap", () => {
    const first = crypto.randomUUID();
    expect(cleanMoveSelection([first, first])).toEqual([first]);
    expect(cleanMoveSelection(Array.from({ length: MOVE_PICKER_LIMIT }, () => crypto.randomUUID()))).toHaveLength(500);
    expect(() => cleanMoveSelection(Array.from({ length: 501 }, () => crypto.randomUUID()))).toThrow(/500/);
  });

  it("PDF branding falls back per asset from client to agency to profile", () => {
    const profile = { name: "Profile", color: "#111111", logoUrl: "https://cdn.invalid/profile.png" };
    const agency = { name: "Agency", color: "#222222", logoUrl: "https://cdn.invalid/agency.png" };
    expect(resolveReportBranding(null, null, profile)).toEqual({ name: "Profile", color: "#111111", logoUrl: profile.logoUrl, source: "profile" });
    expect(resolveReportBranding(null, agency, profile)).toEqual({ name: "Agency", color: "#222222", logoUrl: agency.logoUrl, source: "agency" });
    expect(resolveReportBranding({ name: "Client", color: "#333333", logoUrl: "https://cdn.invalid/client.png" }, agency, profile)).toEqual({ name: "Client", color: "#333333", logoUrl: "https://cdn.invalid/client.png", source: "client" });
    expect(resolveReportBranding({ name: "Client", color: "#333333" }, agency, profile)).toMatchObject({ name: "Client", color: "#333333", logoUrl: agency.logoUrl, source: "client" });
    expect(resolveReportBranding({ name: "Client", logoUrl: "https://cdn.invalid/client.png" }, agency, profile)).toMatchObject({ color: agency.color, logoUrl: "https://cdn.invalid/client.png", source: "client" });
  });

  it("Workspace Rover tab is staff-only and client-space-only", () => {
    expect(showWorkspaceRoverTab("member", "client")).toBe(true);
    expect(showWorkspaceRoverTab("owner", "client")).toBe(true);
    expect(showWorkspaceRoverTab("guest", "client")).toBe(false);
    expect(showWorkspaceRoverTab("member", "team")).toBe(false);
  });

  it("Rover receipts keep only supplied citations actually used in the answer", () => {
    const a = `prospect:${crypto.randomUUID()}`, b = `deal:${crypto.randomUUID()}`, foreign = `prospect:${crypto.randomUUID()}`;
    expect(usedClientCitations(`Used [${a}] and [${b}].`, [a, b, foreign])).toEqual([a, b]);
    expect(usedClientCitations(`Used [${foreign}]`, [a, b])).toEqual([]);
  });

  it("Clients uses one aggregate plus two picker reads, with no per-client queries", async () => {
    const { loadClients } = await import("../agency-clients.functions");
    const calls: string[] = [];
    const rows = [{ id: crypto.randomUUID(), orgId: org, name: `Client ${crypto.randomUUID()}`, color: null, logoPath: null, archivedAt: null, target: null, prospects: 1, openDeals: 2, meetings: 3, lastActivity: null, staff: [] }];
    const aggregate = [{ id: org, name: "Fixture agency", role: "owner", color: null, logoPath: null, staff: [], clients: [rows[0]!, rows[0]!, rows[0]!].map((client, i) => ({ ...client, id: crypto.randomUUID(), name: `Client ${i + 1}` })) }];
    const query = (data: unknown) => {
      const builder = {
        select: () => builder, eq: () => builder, is: () => builder, order: () => builder, limit: () => builder,
        then: (resolve: (value: { data: unknown; error: null }) => unknown) => Promise.resolve({ data, error: null }).then(resolve),
      };
      return builder;
    };
    const db = {
      from: (table: string) => { calls.push(`from:${table}`); return query([]); },
      rpc: (name: string) => { calls.push(`rpc:${name}`); return Promise.resolve({ data: aggregate, error: null }); },
    };
    const result = await loadClients({ supabase: db as never, userId: crypto.randomUUID() });
    expect(result.orgs[0]?.clients).toHaveLength(3);
    expect(calls.sort()).toEqual(["from:client_workspaces", "from:prospects", "rpc:agency_client_cards"]);
  });

  it("K3 live cleanup remains in finally, has time to finish and asserts zero fixture orgs", () => {
    const source = readFileSync("src/lib/__tests__/knowledge-k3-live.test.ts", "utf8");
    expect(source).toMatch(/\}\s*finally\s*\{/);
    expect(source).toContain('from("orgs").delete().in("id", [org, foreign])');
    expect(source).toContain('from("orgs").select("id").in("id", [org, foreign])');
    expect(source).toContain("}, 300_000)");
  });
});
