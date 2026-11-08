import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const raw = readFileSync(`${process.cwd()}/drizzle/migrations/0053_workspace_rover.sql`, "utf8");
const sql = raw.replace(/--[^\n]*/g, "").toLowerCase();
const statements = sql.split(";").map(s => s.trim()).filter(Boolean);
const fn = (name: string) => sql.match(new RegExp(`create or replace function public\\.${name}[\\s\\S]*?end \\$\\$`))?.[0] ?? "";

describe("workspace Rover privileges (0053)", () => {
  it.each(["workspace_agent_runs", "task_agent_assignees"])("%s revokes defaults, then grants client SELECT only", table => {
    expect(statements.filter(s => new RegExp(`^(revoke|grant) .* on public\\.${table}\\b`).test(s))).toEqual([
      `revoke all on public.${table} from public, anon, authenticated`,
      `grant select on public.${table} to authenticated`,
      `grant all on public.${table} to service_role`,
    ]);
  });
  it("has only SELECT policies, scoped to channel readers and non-guest task readers", () => {
    expect(sql).not.toMatch(/create policy \w+ on public\.\w+ for (insert|update|delete|all)/);
    expect(sql).toContain("create policy workspace_agent_runs_channel_read on public.workspace_agent_runs for select to authenticated using (public.channel_access(channel_id))");
    expect(sql).toContain("using (public.task_access(task_id) and public.workspace_role(org_id) is distinct from 'guest')");
  });
  it("stores no message, prompt or comment bodies on runs or audit columns", () => {
    const table = sql.match(/create table if not exists public\.workspace_agent_runs\(([\s\S]*?)\n\);/)?.[1] ?? "";
    const columns = table.split("\n").map(l => l.trim().split(/\s+/)[0]).filter((c): c is string => Boolean(c && /^[a-z_]+$/.test(c) && c !== "foreign"));
    expect(columns).not.toContain("body");
    expect(columns.some(c => /body|prompt|text|content/.test(c))).toBe(false);
    expect(sql.match(/alter table public\.agent_traces add column if not exists (\w+) (\w+)/g)?.map(s => s.split(" ").slice(-2).join(" "))).toEqual(["org_id uuid", "channel_id uuid", "message_id uuid", "work_task_id uuid"]);
  });
  it("keeps the agent runner RPC service-only and the assignment RPC member-guarded", () => {
    expect(sql).toContain("revoke all on function public.agent_task_command(uuid,text,jsonb) from public, anon, authenticated");
    expect(sql).toContain("grant execute on function public.agent_task_command(uuid,text,jsonb) to service_role");
    const assign = fn("agent_assign_command");
    expect(assign).toContain("if r is null or r='guest' then raise exception 'guests cannot assign agents'");
    expect(assign).toContain("not public.task_access(t.id)");
    expect(assign).toContain("u<>a.assigned_by and r not in ('owner','admin','manager')");
  });
  it("refuses done statuses from agents and cross-org scope in SQL", () => {
    const runner = fn("agent_task_command");
    expect(runner).toContain("if st.category='done' then raise exception 'moving to done needs human approval'");
    expect(runner).toContain("t.org_id<>a.org_id or t.space_id<>a.space_id");
    expect(runner).toContain("public.work_person_access(t.org_id,t.space_id,a.assigned_by,false)");
    expect(fn("agent_assignee_guard")).toContain("cross-org agent assignment denied");
  });
  it("forces agent comments internal and read-only", () => {
    const guard = fn("work_comment_agent_guard");
    expect(guard.match(/new\.internal:=true/g)).toHaveLength(2);
    expect(guard).toContain("agent comments cannot be edited");
    expect(guard).toContain("if auth.uid() is not null then raise exception");
    expect(fn("agent_task_command")).toContain("values(t.id,t.org_id,a.assigned_by,left(coalesce(_data->>'body',''),8000),true,a.agent_id)");
  });
  it("allows one running Rover run per thread", () => {
    expect(sql).toContain("create unique index if not exists workspace_agent_runs_one_active on public.workspace_agent_runs(root_message_id) where status='running'");
    expect(sql).toContain("trigger_message_id uuid not null unique");
  });
});
