import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = join(process.cwd(), "drizzle/migrations");
const sql = readdirSync(dir).filter(f => /workspace_chat/.test(f)).map(f => readFileSync(join(dir, f), "utf8")).join("\n").toLowerCase();
describe("chat SQL security contract", () => {
  it.each(["channels", "channel_members", "messages", "message_reactions", "message_files", "saved_items", "channel_pins", "chat_presence"])("%s is RLS-enabled and client read-only", table => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    const policies = sql.match(new RegExp(`create policy [^;]+on public\\.${table}\\b[^;]+`, "g")) ?? [];
    expect(policies).toHaveLength(1); expect(policies[0]).toContain("for select to authenticated");
    expect(sql).toContain(`grant select on public.${table} to authenticated`);
    expect(sql).toContain(`grant all on public.${table} to service_role`);
  });
  it("upload tickets are service-only", () => {
    expect(sql).toContain("alter table public.chat_uploads enable row level security");
    expect(sql).not.toMatch(/grant [^;]+on public.chat_uploads to authenticated/);
    expect(sql).not.toMatch(/create policy [^;]+on public.chat_uploads/);
  });
  it("private/DM access never inherits owner/admin privilege; guests require a client space", () => {
    const access = sql.slice(sql.indexOf("create function public.channel_access"), sql.indexOf("revoke all on function public.channel_access"));
    expect(access).toContain("m.user_id=auth.uid()"); expect(access).toContain("c.kind='public' and m.role<>'guest'");
    expect(access).toContain("cm.channel_id=c.id and cm.user_id=m.user_id");
    expect(access).not.toContain("'owner'"); expect(access).not.toContain("'admin'");
    expect(access).toContain("public.chat_guest_space(c.org_id,c.space_id,m.user_id)");
  });
  it("posting auto-joins public non-guests, archive blocks mutations, edit and moderation are guarded", () => {
    expect(sql).toContain("_action in ('join','send') and c.kind='public'");
    expect(sql).toContain("if c.archived_at is not null then raise exception 'archived channels are read-only'");
    expect(sql).toContain("m.author_id is distinct from u or m.author_kind<>'user'");
    expect(sql).toContain("c.kind='public' and public.chat_moderator(c.id)");
    expect(sql).toContain("create trigger chat_message_membership before insert or update");
  });
  it("pair uniqueness, group sizes, guest DM and mentions are enforced in SQL", () => {
    expect(sql).toContain("create unique index channels_dm_pair on public.channels(org_id,dm_key) where kind='dm'");
    expect(sql).toContain("cardinality(ids)<2 or cardinality(ids)>8");
    expect(sql).toContain("guest dms require their client space and its members");
    expect(sql).toContain("mentions must be channel members");
    expect(sql).toContain("whole-channel mentions require channel admin");
  });
  it("limits are enforced atomically, not by the browser", () => {
    expect(sql).toContain("public.consume_rate_limit(u::text,'chat_'||_action");
    expect(sql).toContain("then 20 when _action='reaction' then 60 else 30 end");
    expect(sql).toContain("when _action='upload' then 3600 else 60 end");
  });
  it("storage uses channel-bound paths, owned unexpired tickets, matching metadata and no update policy", () => {
    for (const cmd of ["read", "upload", "delete"]) expect(sql).toContain(`create policy workspace_files_${cmd} on storage.objects`);
    expect(sql).toContain("split_part(_path,'/',1)=c.org_id::text");
    expect(sql).toContain("split_part(_path,'/',2)=c.id::text");
    expect(sql).toContain("f.user_id=auth.uid() and f.expires_at>now()");
    expect(sql).toContain("extension and mime mismatch"); expect(sql).toContain("size between 1 and 26214400");
    expect(sql).toContain("uploaded file metadata mismatch");
    expect(sql).not.toMatch(/create policy workspace_files_\w+ on storage.objects for update/);
  });
  it("search reads RLS-protected messages in the requested org", () => {
    const fn = readFileSync(join(process.cwd(), "src/lib/chat.functions.ts"), "utf8");
    expect(fn).toContain('.eq("org_id", data.orgId)'); expect(fn).not.toContain("supabaseAdmin");
    expect(sql).toContain("create policy messages_read on public.messages for select to authenticated using(public.channel_access(channel_id))");
  });
  it("data-free private notices replace unsafe raw DELETE events; heartbeat requires live membership", () => {
    expect(sql).toContain("alter publication supabase_realtime drop table public.messages,public.message_reactions,public.channel_members");
    expect(sql).toContain("realtime.send('{}'::jsonb,'chat_changed','workspace-chat:'||target::text,true)");
    expect(sql).toContain("realtime.topic()='workspace-chat:'||auth.uid()::text");
    expect(sql).toContain("public.channel_role(_channel) is null");
    expect(sql).toContain("now()+interval '5 seconds'"); expect(sql).toContain("now()+interval '30 seconds'");
    expect(sql).not.toMatch(/create policy [^;]+on realtime.messages for insert/);
  });
});