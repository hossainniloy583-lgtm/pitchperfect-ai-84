import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
const directory = `${process.cwd()}/drizzle/migrations`;
const sql = readdirSync(directory).filter(f => /workspace_work/.test(f)).map(f => readFileSync(`${directory}/${f}`, "utf8")).join("\n").toLowerCase();
const functions = readFileSync(`${process.cwd()}/src/lib/work.functions.ts`, "utf8");
describe("work SQL policy contract", () => {
  it.each(["task_lists", "task_statuses", "tasks", "task_assignees", "task_watchers", "task_checklist_items", "task_comments", "task_attachments", "task_activity", "message_task_links"])("%s is read-only to signed-in clients", table => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(`grant select on public.${table} to authenticated`);
    expect(sql).toContain(`grant all on public.${table} to service_role`);
    const policies = sql.match(new RegExp(`create policy [^;]+on public\\.${table}\\b[^;]+`, "g"));
    expect(policies).toHaveLength(1); expect(policies?.[0]).toContain("for select to authenticated");
  });
  it("tickets have no client grants or policies", () => {
    expect(sql).toContain("alter table public.task_uploads enable row level security");
    expect(sql).not.toMatch(/grant [^;]+on public.task_uploads to authenticated/);
    expect(sql).not.toMatch(/create policy [^;]+on public.task_uploads/);
  });
  it("guests need client-visible tasks and visible parents, never internal comments", () => {
    expect(sql).toContain("t.client_visible and public.chat_guest_space(t.org_id,t.space_id,auth.uid())");
    expect(sql).toContain("or p.client_visible");
    expect(sql).toContain("not internal or public.workspace_role(org_id)<>'guest'");
    expect(sql).toContain("using(user_id=auth.uid() and public.task_access(task_id))");
  });
  it("roles and comment ownership are checked by the database", () => {
    expect(sql).toContain("guests cannot change tasks"); expect(sql).toContain("manager permission required");
    expect(sql).toContain("cm.author_id<>u"); expect(sql).toContain("cm.internal and r='guest'");
    expect(sql).toContain("archived tasks are read-only");
  });
  it("assignee and mention validation cannot be bypassed", () => {
    expect(sql).toContain("tg_table_name='task_watchers'");
    expect(sql).toContain("unnest(new.mentions) u where not public.work_person_access");
    expect(sql).toContain("then new.internal:=false");
  });
  it("last todo/done cannot be removed and concurrent edits lock the space", () => {
    expect(sql).toContain("create constraint trigger work_status_categories"); expect(sql).toContain("deferrable initially deferred");
    expect(sql).toContain("category='todo'"); expect(sql).toContain("category='done'");
    expect(sql).toContain("perform 1 from public.spaces where id=sid for update");
  });
  it("legacy copy is idempotent and old tasks are retained read-only", () => {
    expect(sql).toContain("legacy_space_task_id uuid unique"); expect(sql).toContain("on conflict(legacy_space_task_id) do nothing");
    expect(sql).toContain("revoke insert,update,delete on public.space_tasks from authenticated,anon");
  });
  it("atomic rate limits use 60 task writes and 20 comments per minute", () => {
    expect(sql).toContain("public.consume_rate_limit(u::text");
    expect(sql).toContain("then 20 else 60 end,60");
  });
  it("myWork is caller-assigned and org-scoped, using the user's RLS client", () => {
    expect(functions).toContain('.eq("task_assignees.user_id", context.userId)');
    expect(functions).toContain('.eq("org_id", data.orgId)');
    expect(functions).not.toContain("supabaseAdmin");
  });
  it("notices contain IDs only and guest recipients are visibility-filtered", () => {
    const notice = sql.slice(sql.indexOf("create function public.work_change_notice"), sql.indexOf("revoke all on function public.work_change_notice"));
    expect(notice).toContain("jsonb_build_object('taskid',rid,'spaceid',sid)");
    expect(notice).toContain("'workspace-chat:'||target::text,true");
    expect(notice).toContain("t.client_visible and not internal_row");
    expect(notice).not.toMatch(/'body'|'description'|'title'/);
    expect(sql).not.toMatch(/alter publication[^;]+add table public.tasks/);
  });
  it("cross-org task/list/status/child and message-to-task access is bound", () => {
    expect(sql).toContain("references public.task_lists(id,org_id,space_id)");
    expect(sql).toContain("references public.task_statuses(id,org_id,space_id)");
    expect(sql).toContain("cross-org child denied");
    expect(sql).toContain("msg.org_id<>oid"); expect(sql).toContain("not public.channel_access(msg.channel_id)");
    expect(sql).toContain("c.org_id=(_data->>'orgid')::uuid");
    expect(sql).toContain("readable active message and target write access required");
  });
  it("files require task-bound owned, unexpired, unused tickets and matching storage metadata", () => {
    expect(sql).toContain("split_part(_path,'/',2)='tasks'");
    expect(sql).toContain("split_part(_path,'/',3)=t.id::text");
    expect(sql).toContain("ticket.user_id<>u or ticket.expires_at<=now() or ticket.attached_at is not null");
    expect(sql).toContain("uploaded file metadata mismatch");
    expect(sql).toContain("between 1 and 26214400");
    for (const action of ["read", "upload", "delete"]) expect(sql).toContain(`create policy workspace_task_files_${action} on storage.objects`);
    expect(sql).not.toMatch(/create policy workspace_task_files_\w+ on storage.objects for update/);
    expect(functions).toContain("WORK_LIMITS.signedUrlSeconds");
  });
});