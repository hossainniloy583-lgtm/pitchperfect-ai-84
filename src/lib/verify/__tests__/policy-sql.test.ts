import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Static assertions over the applied court migrations: every court table must be
// RLS-enabled, owner-readable only, and client-write-proof; the proof bucket must
// be private with owner-prefixed paths. Complements the live isolation tests,
// which need a session and skip without one.
const dir = join(process.cwd(), "drizzle/migrations");
const sql = readdirSync(dir)
  .filter((f) => /verifier|court|proof/.test(f))
  .map((f) => readFileSync(join(dir, f), "utf8"))
  .join("\n")
  .toLowerCase();

const COURT_TABLES = [
  "verifications",
  "verification_findings",
  "verifier_rules",
  "verifier_rulebooks",
  "verifier_suggestions",
  "proof_items",
  "proof_attachments",
];

describe("court table policies and grants (migration SQL)", () => {
  it.each(COURT_TABLES)("%s is RLS-enabled with an owner-only read policy", (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    // Exactly one client-facing policy: SELECT for the owner.
    const policies = sql.match(new RegExp(`create policy [^;]+on public\\.${table}\\b[^;]+`, "g")) ?? [];
    expect(policies.length).toBe(1);
    expect(policies[0]).toContain("for select");
    expect(policies[0]).toContain("auth.uid()");
  });

  it.each(COURT_TABLES)("%s grants authenticated SELECT only, never writes", (table) => {
    // 0040 revoked all client privileges before re-granting SELECT, so earlier wider grants are retired.
    const revoked = sql.includes(`revoke all on public.${table} from public, anon, authenticated`) ||
      new RegExp(`revoke all on public\\.[a-z_., ]*\\b${table}\\b[a-z_., ]* from public, anon, authenticated`).test(sql);
    expect(revoked).toBe(true);
    const grants = sql.match(new RegExp(`grant [^;]+on public\\.[a-z_., ]*\\b${table}\\b[a-z_., ]* to authenticated`, "g")) ?? [];
    expect(grants.length).toBeGreaterThan(0);
    for (const g of grants) expect(g).toMatch(/grant select\b/);
    for (const g of grants) expect(g).not.toMatch(/insert|update|delete/);
    expect(sql).toMatch(new RegExp(`grant all on public\\.[a-z_., ]*\\b${table}\\b[a-z_., ]* to service_role`));
  });

  it("verifier_ai_cache is service-role only: RLS on, no client grant, no client policy", () => {
    expect(sql).toContain("alter table public.verifier_ai_cache enable row level security");
    expect(sql).toContain("revoke all on public.verifier_ai_cache from public, anon, authenticated");
    expect(sql).not.toMatch(/grant [^;]+on public\.verifier_ai_cache[^;]+to (authenticated|anon)/);
    expect(sql).not.toMatch(/create policy [^;]+on public\.verifier_ai_cache/);
  });

  it("proof storage bucket is private with owner-prefixed read, upload and delete policies", () => {
    for (const cmd of ["select", "insert", "delete"]) {
      const policy = sql.match(new RegExp(`create policy [^;]+on storage\\.objects[^;]+for ${cmd}[^;]+`, "g")) ?? [];
      const proof = policy.filter((p) => p.includes("'proof'"));
      expect(proof.length).toBe(1);
      expect(proof[0]).toMatch(/foldername\(name\)\)\[1\] = \(?auth\.uid\(\)\)?::text/);
    }
    // No UPDATE policy: proof files are immutable once uploaded.
    expect(sql).not.toMatch(/create policy [^;]+on storage\.objects[^;]+for update[^;]+'proof'/);
  });
});
