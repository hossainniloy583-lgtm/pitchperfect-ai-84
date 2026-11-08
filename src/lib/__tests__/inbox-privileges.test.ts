import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const raw = readFileSync(`${process.cwd()}/drizzle/migrations/0052_workspace_inbox_profiles_search.sql`, "utf8");
const sql = raw.replace(/--[^\n]*/g, "").toLowerCase();
const statements = sql.split(";").map(s => s.trim()).filter(Boolean);

describe("inbox, settings and profile privileges", () => {
  it.each(["notifications", "notification_settings", "workspace_profiles"])("%s revokes defaults, then grants client SELECT only", table => {
    const grants = statements.filter(s => new RegExp(`^(revoke|grant) .* on public\\.${table}\\b`).test(s));
    expect(grants).toEqual([
      `revoke all on public.${table} from public, anon, authenticated`,
      `grant select on public.${table} to authenticated`,
      `grant all on public.${table} to service_role`,
    ]);
  });
  it("has no client write policies on any new table or the avatar bucket", () => {
    expect(sql).not.toMatch(/create policy \w+ on public\.(notifications|notification_settings|workspace_profiles) for (insert|update|delete|all)/);
    expect(sql).not.toMatch(/create policy \w+ on storage\.objects for (insert|update|delete|all)/);
  });
  it("lets each user read only their own notifications, re-checking subject access at display time", () => {
    expect(sql).toContain("create policy notifications_own_read on public.notifications for select to authenticated using(user_id=auth.uid() and public.inbox_visible(subject_type,subject_id))");
    expect(sql).toContain("create policy notification_settings_own_read on public.notification_settings for select to authenticated using(user_id=auth.uid())");
  });
  it("stores no message, comment or doc bodies on notification rows", () => {
    const table = sql.match(/create table if not exists public\.notifications\(([\s\S]*?)\);/)?.[1] ?? "";
    const columns = table.split("\n").map(l => l.trim().split(/\s+/)[0]).filter(c => c && /^[a-z_]+$/.test(c) && !["unique", "foreign"].includes(c));
    expect(columns).toEqual(["id", "org_id", "user_id", "kind", "subject_type", "subject_id", "actor_id", "space_id", "dedupe_key", "created_at", "read_at", "archived_at"]);
  });
  it("creates notifications only through inbox_notify, which skips the actor, non-members, muted kinds and unreadable subjects", () => {
    const fn = sql.match(/create or replace function public\.inbox_notify[\s\S]*?end \$\$/)?.[0] ?? "";
    expect(fn).toContain("_user is not distinct from _actor then return false");
    expect(fn).toContain("not exists(select 1 from public.members where org_id=_org and user_id=_user) then return false");
    expect(fn).toContain("_kind=any(muted_kinds)) then return false");
    expect(fn).toContain("not public.inbox_user_can_read(_user,_type,_subject) then return false");
    expect(fn).toContain("on conflict(user_id,dedupe_key) do nothing");
    expect(sql.match(/insert into public\.notifications/g)).toHaveLength(1);
  });
  it("keeps internal helpers private and exposes only caller-own commands and read checks", () => {
    for (const fn of ["inbox_user_can_read(uuid,text,uuid)", "inbox_notify(uuid,uuid,text,text,uuid,uuid,uuid,text)", "inbox_due_reminders(integer)", "inbox_quiet(uuid)", "inbox_message_trigger()", "inbox_assignee_trigger()", "inbox_comment_trigger()", "inbox_status_trigger()", "inbox_doc_trigger()"])
      expect(sql).toContain(`revoke all on function public.${fn} from public, anon, authenticated`);
    const authenticatedExec = [...sql.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to authenticated/g)].map(m => m[1]).sort();
    expect(authenticatedExec).toEqual(["inbox_command", "inbox_visible", "profile_avatar_readable", "profile_command", "search_rate_check", "workspace_profile_visible"]);
    expect(sql).toContain("grant execute on function public.inbox_due_reminders(integer) to service_role");
  });
  it("sends id-only realtime notices", () => {
    const sends = raw.match(/realtime\.send\(([^;]*)\);/g) ?? [];
    expect(sends).toEqual([
      "realtime.send(jsonb_build_object('notificationId',nid),'inbox_changed','workspace-chat:'||_user::text,true);",
      "realtime.send('{}'::jsonb,'inbox_changed','workspace-chat:'||u::text,true);",
    ]);
  });
  it("scopes commands to the caller and rate limits them", () => {
    const inbox = sql.match(/create or replace function public\.inbox_command[\s\S]*?end \$\$/)?.[0] ?? "";
    expect(inbox.match(/update public\.notifications set [^;]*where user_id=u /g)).toHaveLength(4);
    expect(inbox).toContain("consume_rate_limit(u::text,'inbox_write',60,60)");
    const profile = sql.match(/create or replace function public\.profile_command[\s\S]*?end \$\$/)?.[0] ?? "";
    expect(profile).toContain("consume_rate_limit(u::text,'profile_write',20,60)");
    expect(profile).not.toMatch(/_data->>'(userid|user_id)'/);
    expect(sql).toContain("consume_rate_limit(auth.uid()::text,'workspace_search',30,60)");
  });
  it("hides guests' view to their client space and keeps avatars at a fixed per-user path", () => {
    expect(sql).toMatch(/workspace_profile_visible[\s\S]*me\.role<>'guest' or exists\([\s\S]*s\.kind='client'/);
    expect(sql).toContain("avatar_path=user_id::text||'/avatar'");
    expect(sql).toContain("create policy profile_avatars_read on storage.objects for select to authenticated using(bucket_id='profile-avatars' and public.profile_avatar_readable(name))");
  });
  it("makes due reminders once per task per person per local day", () => {
    expect(sql).toContain("'due:'||r.id::text||':'||today::text");
    expect(sql).toMatch(/t\.archived_at is null and t\.completed_at is null/);
  });
});
