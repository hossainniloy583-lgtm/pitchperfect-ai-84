import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Live catalog assertions run wherever the database connection (PG* env) is available;
// the migration text checks always run.
const live = Boolean(process.env["PGHOST"]);
const query = (sql: string) =>
  execFileSync("psql", ["-At", "-F", "|", "-c", sql], { encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean)
    .map(line => line.split("|"));

const migration = readFileSync(`${process.cwd()}/drizzle/migrations/0054_legacy_privilege_lockdown.sql`, "utf8")
  .replace(/--[^\n]*/g, "")
  .toLowerCase();

const TABLES = `from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p')`;
const FUNCS = `from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`;

// SECURITY DEFINER functions signed-in callers may run directly: caller-own RPCs used by
// server functions, plus helpers evaluated inside RLS or storage policies (which run as the caller).
const AUTHENTICATED_RPCS = [
  "accept_workspace_invite", "agent_assign_command", "chat_command", "chat_heartbeat", "chat_list_channels", "connect_command",
  "create_workspace_invite", "create_workspace_org", "create_workspace_space", "doc_command", "inbox_command",
  "profile_command", "revoke_workspace_invite", "search_rate_check", "set_channel_notify", "work_command",
  "work_file_command",
];
const POLICY_HELPERS = [
  "channel_access", "channel_role", "doc_access", "inbox_visible", "task_access", "workspace_access",
  "workspace_profile_visible", "workspace_role", "chat_storage_access", "chat_storage_delete", "chat_storage_upload",
  "doc_storage_read", "doc_storage_upload", "profile_avatar_readable", "work_storage_delete", "work_storage_read",
  "work_storage_upload",
];

describe("legacy privilege lockdown migration", () => {
  it("computes authenticated grants from permissive, non-false policies and never edits a policy", () => {
    expect(migration).toContain("revoke all on table public.%i from public, anon");
    expect(migration).toContain("revoke truncate, references, trigger on table public.%i from authenticated");
    expect(migration).toMatch(/from pg_policies p[\s\S]*p\.permissive = 'permissive'[\s\S]*p\.cmd in \(_cmd, 'all'\)/);
    expect(migration).toContain("coalesce(btrim(p.qual), '') <> 'false'");
    expect(migration).not.toMatch(/(create|alter|drop) policy/);
  });
  it("re-grants anon only the contact form insert", () => {
    expect(migration.match(/grant [^;]* to anon/g)).toEqual(["grant insert on table public.contact_messages to anon"]);
  });
});

describe.skipIf(!live)("live table privileges (every public table)", () => {
  it("anon has no table privilege except INSERT on contact_messages", () => {
    const rows = query(`select c.relname,
      has_table_privilege('anon', c.oid, 'SELECT'), has_table_privilege('anon', c.oid, 'INSERT'),
      has_table_privilege('anon', c.oid, 'UPDATE'), has_table_privilege('anon', c.oid, 'DELETE'),
      has_table_privilege('anon', c.oid, 'TRUNCATE,REFERENCES,TRIGGER'),
      has_any_column_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') ${TABLES}`);
    expect(rows.length).toBeGreaterThan(90);
    const leaks = rows.filter(([table, s, i, u, d, other, column]) =>
      table === "contact_messages" ? !(s === "f" && i === "t" && u === "f" && d === "f" && other === "f") : [s, i, u, d, other, column].includes("t"),
    );
    expect(leaks).toEqual([]);
  });

  it("no table can be truncated by anon or authenticated", () => {
    const rows = query(`select c.relname ${TABLES} and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))`);
    expect(rows).toEqual([]);
  });

  it("every authenticated table privilege is backed by a permissive policy for that command", () => {
    const rows = query(`select c.relname, x.cmd from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) as x(cmd)
      where n.nspname = 'public' and c.relkind in ('r','p') and (has_table_privilege('authenticated', c.oid, x.cmd) or has_any_column_privilege('authenticated', c.oid, replace(x.cmd, 'DELETE', 'SELECT')) and x.cmd <> 'DELETE')
        and not exists (
          select 1 from pg_policies p
          where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'PERMISSIVE'
            and p.cmd in (x.cmd, 'ALL') and p.roles && array['authenticated','public']::name[]
            and coalesce(btrim(p.qual), '') <> 'false' and coalesce(btrim(p.with_check), '') <> 'false')`);
    expect(rows).toEqual([]);
  });

  it("authenticated never holds REFERENCES or TRIGGER", () => {
    expect(query(`select c.relname ${TABLES} and has_table_privilege('authenticated', c.oid, 'REFERENCES,TRIGGER')`)).toEqual([]);
  });
});

describe.skipIf(!live)("live function privileges", () => {
  it("no SECURITY DEFINER function is executable by anon or lacks a fixed search_path", () => {
    const rows = query(`select p.proname, has_function_privilege('anon', p.oid, 'EXECUTE'),
      coalesce(array_to_string(p.proconfig, ','), '') ${FUNCS} and p.prosecdef`);
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter(([, anon]) => anon === "t")).toEqual([]);
    expect(rows.filter(([, , config]) => !/(^|,)search_path=/.test(config ?? ""))).toEqual([]);
  });

  it("anon can execute no public function at all", () => {
    expect(query(`select p.proname ${FUNCS} and has_function_privilege('anon', p.oid, 'EXECUTE')`)).toEqual([]);
  });

  it("trigger functions are not directly executable by clients", () => {
    expect(query(`select p.proname ${FUNCS} and p.prorettype = 'trigger'::regtype
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`)).toEqual([]);
  });

  it("signed-in callers can run only the intended RPCs and policy helpers", () => {
    const rows = query(`select distinct p.proname ${FUNCS} and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE') order by 1`).map(([name]) => name);
    expect(rows).toEqual([...AUTHENTICATED_RPCS, ...POLICY_HELPERS].sort());
  });

  it("has_role is server-only and no policy depends on it", () => {
    expect(query(`select p.proname ${FUNCS} and p.proname = 'has_role' and has_function_privilege('service_role', p.oid, 'EXECUTE')`)).toEqual([["has_role"]]);
    expect(query(`select policyname from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~* '(^|[^_])has_role'`)).toEqual([]);
  });

  it("chat_moderator and internal helpers stay service-only", () => {
    const rows = query(`select p.proname ${FUNCS} and p.proname in ('has_role','chat_moderator','consume_rate_limit','reserve_usage','settle_usage','inbox_notify','agent_task_command')
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')`);
    expect(rows).toEqual([]);
  });
});
