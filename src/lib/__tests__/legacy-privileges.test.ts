import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";

// Live catalog assertions run wherever the database connection (PG* env) is available;
// the migration text checks always run. Keep subprocesses asynchronous so a full catalog
// scan never blocks Vitest's worker RPC event loop.
const live = Boolean(process.env["PGHOST"]);
const query = (sql: string): Promise<string[][]> =>
  new Promise((resolve, reject) => {
    execFile("psql", ["-At", "-F", "|", "-c", sql], { encoding: "utf8" }, (error, stdout) => {
      if (error) return reject(error);
      resolve(stdout.trim().split("\n").filter(Boolean).map(line => line.split("|")));
    });
  });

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
  "client_portal_command",
  "client_report_command",
  // Agency A4a: manager-checked client playbook writes; reads stay on caller-scoped table policies.
  "agency_playbook_command",
  // Agency A4a: manager-only settings and hash-bound internal decisions; client release stays snapshot-only.
  "client_approval_command",
  // Agency A4a: manager-only client ladder/budget/kill-switch writes; changes audit actor and fields only.
  "client_guardrail_command",
  // Agency A4a: manager-only service targets and caller-scoped count-only SLA cards.
  "client_sla_command", "agency_sla_cards",
  // Agency A4b: scoped sender profiles and identity assignment; domain verification stays server-owned.
  "client_sender_identity_command",
  "hubspot_client_command",
  "agency_domain_command",
  // Agency A5a: caller-status plus owner/admin MFA policy changes; enabling requires an AAL2 session.
  "org_security_command", "audit_org_export", "suppression_command", "org_retention_command",
  // Agency A5b: owner/admin SSO policy plus OAuth-only exact-domain auto-join (never assigns a client).
  "org_sso_command", "join_org_by_email_domain",
  // Agency A2: count-only aggregate; the function checks the caller's org/space role and returns no row bodies.
  "agency_overview",
  // Clients page: one caller-scoped aggregate, no per-client RPC loop or unscoped rows.
  "agency_client_cards",
  // Agency A1a: caller-checked move tool and house account (role checks run inside, as auth.uid())
  "rover_house_space", "rover_move_to_client", "rover_move_to_personal",
  // Prospects P1: read-only pages authenticate once, then apply exact Personal or rover_scope_readable filters.
  "prospect_list_page_v2", "prospect_filter_counts_v2", "prospect_list_page_v3", "prospect_filter_counts_v3", "prospect_assign_command", "prospect_duplicate_candidates", "prospect_merge",
];
const POLICY_HELPERS = [
  "channel_access", "channel_role", "doc_access", "inbox_visible", "task_access", "workspace_access",
  "workspace_profile_visible", "workspace_role", "chat_storage_access", "chat_storage_delete", "chat_storage_upload",
  "doc_storage_read", "doc_storage_upload", "profile_avatar_readable", "work_storage_delete", "work_storage_read",
  "work_storage_upload",
  // Knowledge K3: org knowledge policies (caller's own role/space access only)
  "org_knowledge_readable", "org_knowledge_admin", "org_knowledge_file_readable",
  // Agency A1a: client-row read policies and the server scope check
  "rover_scope_readable", "rover_scope_role",
  // Agency A5a: organization membership-aware AAL checks used by scoped policies and the global function guard.
  "org_mfa_required", "org_mfa_satisfied",
  // Agency A5b: organization membership-aware OAuth/SAML-only staff checks.
  "org_sso_required", "org_sso_satisfied",
  // Agency A1b: org Verifier rulebook read policies (caller's own non-guest org role only)
  "rover_org_staff",
  "portal_space_readable",
  "portal_internal_access",
];

describe("legacy privilege lockdown migration", () => {
  it("computes authenticated grants from permissive, non-false policies and never edits a policy", async () => {
    expect(migration).toContain("revoke all on table public.%i from public, anon");
    expect(migration).toContain("revoke truncate, references, trigger on table public.%i from authenticated");
    expect(migration).toMatch(/from pg_policies p[\s\S]*p\.permissive = 'permissive'[\s\S]*p\.cmd in \(_cmd, 'all'\)/);
    expect(migration).toContain("coalesce(btrim(p.qual), '') <> 'false'");
    expect(migration).not.toMatch(/(create|alter|drop) policy/);
  });
  it("re-grants anon only the contact form insert", async () => {
    expect(migration.match(/grant [^;]* to anon/g)).toEqual(["grant insert on table public.contact_messages to anon"]);
  });
});

describe.skipIf(!live)("live table privileges (every public table)", () => {
  it("anon has no table privilege except INSERT on contact_messages", async () => {
    const rows = await query(`select c.relname,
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

  it("A5b credentials, events, usage and delivery logs are service-only", async () => {
    const tables = "'org_api_keys','org_api_key_usage','org_webhook_endpoints','org_webhook_events','org_webhook_dispatches','org_webhook_delivery_logs','org_telegram_links','org_telegram_link_codes','org_telegram_notifications'";
    expect(await query(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in (${tables}) and (has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))`)).toEqual([]);
    expect(await query(`select has_function_privilege('authenticated',p.oid,'EXECUTE')::text ${FUNCS} and p.proname='org_api_key_authenticate'`)).toEqual([["false"]]);
    expect(await query(`select p.proname ${FUNCS} and p.proname in ('redeem_org_telegram_link','queue_org_telegram_alert','queue_org_telegram_request_alert','queue_org_telegram_event_alert') and has_function_privilege('authenticated',p.oid,'EXECUTE')`)).toEqual([]);
  });

  it("no table can be truncated by anon or authenticated", async () => {
    const rows = await query(`select c.relname ${TABLES} and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))`);
    expect(rows).toEqual([]);
  });

  it("every authenticated table privilege is backed by a permissive policy for that command", async () => {
    const rows = await query(`select c.relname, x.cmd from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) as x(cmd)
      where n.nspname = 'public' and c.relkind in ('r','p') and (has_table_privilege('authenticated', c.oid, x.cmd) or has_any_column_privilege('authenticated', c.oid, replace(x.cmd, 'DELETE', 'SELECT')) and x.cmd <> 'DELETE')
        and not exists (
          select 1 from pg_policies p
          where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'PERMISSIVE'
            and p.cmd in (x.cmd, 'ALL') and p.roles && array['authenticated','public']::name[]
            and coalesce(btrim(p.qual), '') <> 'false' and coalesce(btrim(p.with_check), '') <> 'false')`);
    expect(rows).toEqual([]);
  });

  it("authenticated never holds REFERENCES or TRIGGER", async () => {
    expect(await query(`select c.relname ${TABLES} and has_table_privilege('authenticated', c.oid, 'REFERENCES,TRIGGER')`)).toEqual([]);
  });
});

describe.skipIf(!live)("live function privileges", () => {
  it("portal report tables are SELECT-only and report tokens/builders are service-only", async () => {
    const rows = await query(`select 'table:' || c.relname, x.cmd from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) x(cmd)
      where n.nspname = 'public' and c.relkind in ('r','p') and c.relname in ('client_share_items','client_reports','client_report_schedules','report_links')
      and has_table_privilege('authenticated', c.oid, x.cmd)
      union all select 'anon:' || c.relname, x.cmd from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) x(cmd)
      where n.nspname = 'public' and c.relkind in ('r','p') and c.relname in ('client_share_items','client_reports','client_report_schedules','report_links')
      and has_table_privilege('anon', c.oid, x.cmd)
      union all select 'function:' || p.proname, 'EXECUTE' ${FUNCS}
      and p.proname in ('client_report_build','read_report_link','read_report_link_at') and has_function_privilege('authenticated',p.oid,'EXECUTE')
      order by 1,2`);
    expect(rows).toEqual(["client_report_schedules", "client_reports", "client_share_items", "report_links"].map(t => [`table:${t}`, "SELECT"]));
  });
  it("no SECURITY DEFINER function is executable by anon or lacks a fixed search_path", async () => {
    const rows = await query(`select p.proname, has_function_privilege('anon', p.oid, 'EXECUTE'),
      coalesce(array_to_string(p.proconfig, ','), '') ${FUNCS} and p.prosecdef`);
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter(([, anon]) => anon === "t")).toEqual([]);
    expect(rows.filter(([, , config]) => !/(^|,)search_path=/.test(config ?? ""))).toEqual([]);
  });

  it("anon can execute no public function at all", async () => {
    expect(await query(`select p.proname ${FUNCS} and has_function_privilege('anon', p.oid, 'EXECUTE')`)).toEqual([]);
  });

  it("trigger functions are not directly executable by clients", async () => {
    expect(await query(`select p.proname ${FUNCS} and p.prorettype = 'trigger'::regtype
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`)).toEqual([]);
  });

  it("signed-in callers can run only the intended RPCs and policy helpers", async () => {
    const rows = (await query(`select distinct p.proname ${FUNCS} and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE') order by 1`)).map(([name]) => name);
    expect(rows).toEqual([...AUTHENTICATED_RPCS, ...POLICY_HELPERS].sort());
  });

  it("has_role is server-only and no policy depends on it", async () => {
    expect(await query(`select p.proname ${FUNCS} and p.proname = 'has_role' and has_function_privilege('service_role', p.oid, 'EXECUTE')`)).toEqual([["has_role"]]);
    expect(await query(`select policyname from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~* '(^|[^_])has_role'`)).toEqual([]);
  });

  it("chat_moderator and internal helpers stay service-only", async () => {
    const rows = await query(`select p.proname ${FUNCS} and p.proname in ('has_role','chat_moderator','consume_rate_limit','reserve_usage','reserve_agency_usage','settle_usage','queue_agency_usage_alerts','inbox_notify','agent_task_command','rover_move_set_scope','rover_scope_guard')
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')`);
    expect(rows).toEqual([]);
  });
});

describe.skipIf(!live)("knowledge K3 catalog", { timeout: 60_000 }, () => {
  const KT = "('business_facts','knowledge_sources','knowledge_chunks')";
  it("knowledge tables are read-only for signed-in users and invisible to anon", async () => {
    const privs = (role: string) => query(`select c.relname, string_agg(p, ',' order by p) from pg_class c join pg_namespace n on n.oid = c.relnamespace,
      unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p where n.nspname = 'public' and c.relname in ${KT} and has_table_privilege('${role}', c.oid, p) group by 1 order by 1`);
    expect(await privs("authenticated")).toEqual([["business_facts", "SELECT"], ["knowledge_chunks", "SELECT"], ["knowledge_sources", "SELECT"]]);
    expect(await privs("anon")).toEqual([]);
    expect(await query(`select count(*) from pg_policies where schemaname='public' and tablename in ${KT} and cmd <> 'SELECT'`)).toEqual([["0"]]);
  });
  it("every row has exactly one owner", async () => {
    for (const t of ["business_facts", "knowledge_sources", "knowledge_chunks"]) {
      const [[def]] = await query(`select pg_get_constraintdef(oid) from pg_constraint where conname = '${t}_owner_chk'`) as [[string]];
      expect(def).toMatch(/num_nonnulls\(user_id, org_id\) = 1/);
    }
  });
  it("org search runs as the caller and the scope guard is service-only", async () => {
    expect(await query(`select p.prosecdef::text ${FUNCS} and p.proname = 'knowledge_search_org'`)).toEqual([["false"]]);
    expect(await query(`select has_function_privilege('authenticated', p.oid, 'EXECUTE')::text ${FUNCS} and p.proname = 'knowledge_org_scope_guard'`)).toEqual([["false"]]);
  });
  it("org files: one SELECT-only storage policy, no client writes under org/", async () => {
    expect(await query(`select cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname='knowledge_files_org_read'`)).toEqual([["SELECT"]]);
    expect(await query(`select count(*) from pg_policies where schemaname='storage' and tablename='objects' and cmd <> 'SELECT' and coalesce(qual,'') || coalesce(with_check,'') ~ 'knowledge-files'`)).toEqual([["0"]]);
  });
});

describe.skipIf(!live)("agency A1a catalog", { timeout: 60_000 }, () => {
  const CORE = ["prospects", "analyses", "outreach_messages", "prospect_notes", "prospect_activities", "deals", "contacts", "leads", "lead_search_jobs", "lead_chats",
    "offers", "proof_items", "signals", "signal_monitors", "desk_alerts", "verifications", "agent_missions", "agent_tasks", "agent_messages", "agent_artifacts", "import_runs"];
  const list = CORE.map((t) => `'${t}'`).join(",");
  const flat = (col: string) => `replace(coalesce(${col}, ''), E'\\n', ' ')`;
  it("every core table has the one-owner CHECK, the scope guard trigger and a staff-only client read policy", async () => {
    const chk = await query(`select conrelid::regclass::text, pg_get_constraintdef(oid) from pg_constraint where conname = conrelid::regclass::text || '_scope_chk' and conrelid::regclass::text in (${list}) order by 1`);
    expect(chk.map(([t]) => t).sort()).toEqual([...CORE].sort());
    for (const [t, def] of chk) expect({ t, ok: /\(org_id IS NULL\) AND \(space_id IS NULL\)\) OR \(\(org_id IS NOT NULL\) AND \(space_id IS NOT NULL\)/.test(def!) }).toEqual({ t, ok: true });
    const trg = (await query(`select tgrelid::regclass::text from pg_trigger where tgname = tgrelid::regclass::text || '_rover_scope' and not tgisinternal order by 1`)).map(([t]) => t);
    expect(trg.filter((t) => CORE.includes(t!)).sort()).toEqual([...CORE].sort());
    const pol = await query(`select tablename, cmd, ${flat("qual")} from pg_policies where schemaname='public' and policyname = tablename || '_client_read' and tablename in (${list}) order by 1`);
    expect(pol.map(([t]) => t).sort()).toEqual([...CORE].sort());
    for (const [t, cmd, qual] of pol) expect({ t, cmd, qual }).toEqual({ t, cmd: "SELECT", qual: "((org_id IS NOT NULL) AND rover_scope_readable(org_id, space_id))" });
  });
  it("personal policies exclude client rows; no write policy can touch a client row", async () => {
    const rows = await query(`select tablename, policyname, ${flat("qual")}, ${flat("with_check")} from pg_policies where schemaname='public'
      and tablename in (${list}) and policyname <> tablename || '_client_read' and policyname <> 'portal_guest_no_core_read'`);
    expect(rows.length).toBeGreaterThan(20);
    for (const [t, p, qual, check] of rows) expect({ t, p, ok: /org_id IS NULL/.test(qual!) && (check === "" || /org_id IS NULL/.test(check!)) }).toEqual({ t, p, ok: true });
  });
  it("the staff check excludes guests and anon", async () => {
    const [[def]] = await query(`select ${flat("pg_get_functiondef(p.oid)")} ${FUNCS} and p.proname = 'rover_scope_readable'`) as [[string]];
    expect(def).toContain("'owner','admin','manager','member'");
    expect((await query(`select has_function_privilege('anon', p.oid, 'EXECUTE')::text ${FUNCS} and p.proname in ('rover_scope_readable','rover_scope_role','rover_move_to_client','rover_move_to_personal','rover_house_space')`)).flat()).toEqual(["false", "false", "false", "false", "false"]);
  });
});
