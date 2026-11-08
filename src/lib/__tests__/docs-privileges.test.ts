import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const raw = readFileSync(`${process.cwd()}/drizzle/migrations/0051_workspace_space_docs.sql`, "utf8");
const sql = raw.replace(/--[^\n]*/g, "").toLowerCase();
const statements = sql.split(";").map(s => s.trim()).filter(Boolean);
const readable = ["space_docs", "doc_versions", "doc_templates", "doc_links", "doc_activity"];
const serviceOnly = ["doc_uploads"];

describe("space docs explicit privileges", () => {
  it.each([...readable, ...serviceOnly])("%s revokes defaults before narrow grants", table => {
    const grants = statements.filter(s => new RegExp(`^(revoke|grant) .* on public\\.${table}\\b`).test(s));
    expect(grants[0]).toBe(`revoke all on public.${table} from public, anon, authenticated`);
    expect(grants.at(-1)).toBe(`grant all on public.${table} to service_role`);
    const client = grants.filter(s => s.startsWith("grant") && /to (anon|authenticated|public)\b/.test(s));
    expect(client).toEqual(serviceOnly.includes(table) ? [] : [`grant select on public.${table} to authenticated`]);
  });
  it("removes the legacy client write policies and the title-leaking activity trigger", () => {
    for (const name of ["doc_insert", "doc_update", "doc_read"]) expect(sql).toContain(`drop policy if exists ${name} on public.space_docs`);
    expect(sql).toContain("drop trigger if exists doc_activity on public.space_docs");
    expect(sql).not.toMatch(/create policy \w+ on public\.(space_docs|doc_\w+) for (insert|update|delete|all)/);
  });
  it("routes every read through doc_access, with guest versions limited to shared snapshots", () => {
    expect(sql).toContain("create policy docs_read on public.space_docs for select to authenticated using(public.doc_access(id))");
    expect(sql).toContain("using(public.doc_access(doc_id) and (client_visible or public.workspace_role(org_id)<>'guest'))");
    expect(sql).toMatch(/doc_access[\s\S]*workspace_role\(d\.org_id\)<>'guest' or \(public\.chat_guest_space[\s\S]*doc_chain_visible/);
  });
  it("keeps internal helpers private and exposes only the command RPC and read helpers", () => {
    for (const fn of ["doc_chain_visible(uuid)", "doc_check_node(jsonb,uuid,uuid,integer)", "doc_validate_body(jsonb,uuid,uuid)", "doc_guard()", "doc_change_notice()", "doc_after_write(uuid,uuid,boolean,text)", "doc_backfill_legacy()"])
      expect(sql).toContain(`revoke all on function public.${fn} from public, anon, authenticated`);
    expect(sql).toContain("grant execute on function public.doc_command(text,jsonb) to authenticated");
    expect(sql).not.toMatch(/grant execute on function public\.doc_backfill_legacy\(\) to authenticated/);
  });
  it("sends body-free doc notices with ids only", () => {
    const sends = raw.match(/realtime\.send\(([^;]*)\);/g) ?? [];
    expect(sends).toEqual(["realtime.send(jsonb_build_object('docId',d.id,'spaceId',d.space_id),'doc_changed','workspace-chat:'||target::text,true);"]);
  });
  it("keeps audit rows free of bodies and titles", () => {
    const table = sql.match(/create table if not exists public\.doc_activity\(([^;]*)\)/)?.[1] ?? "";
    expect(table).not.toMatch(/\bbody|\btitle/);
  });
  it("is idempotent: guarded DDL, conflict-safe seeds and a re-runnable backfill", () => {
    expect(statements.filter(s => s.startsWith("create table")).every(s => s.startsWith("create table if not exists"))).toBe(true);
    expect(statements.filter(s => s.startsWith("alter table public.space_docs add column")).every(s => s.includes("if not exists"))).toBe(true);
    expect(sql).toMatch(/insert into public\.doc_templates[\s\S]*on conflict\(id\) do nothing/);
    expect(sql).toMatch(/where d\.body<>'' and d\.body_json='\{"type":"doc","content":\[\]\}'::jsonb/);
    expect(sql).toMatch(/where not exists\(select 1 from public\.doc_versions v where v\.doc_id=d\.id\) on conflict do nothing/);
  });
});
