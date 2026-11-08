import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
it.skipIf(!session)("live work role, guest, comments, assignment, files, isolation and message conversion", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const uid = s.user.id, other = crypto.randomUUID(), org = crypto.randomUUID(), foreign = crypto.randomUUID(), space = crypto.randomUUID(), foreignSpace = crypto.randomUUID();
  const objects: string[] = [];
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const deny = (r: { error: unknown }) => expect(r.error).toBeTruthy();
  const command = (action: string, data: Json) => client.rpc("work_command", { _action: action, _data: data });
  try {
    ok(await admin.from("orgs").insert([{ id: org, name: "work-2a-fixture", created_by: uid }, { id: foreign, name: "work-2a-foreign-fixture", created_by: other }]));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: "work@example.invalid", role: "owner" }, { org_id: org, user_id: other, email: "other@example.invalid", role: "member" }, { org_id: foreign, user_id: other, email: "other@example.invalid", role: "owner" }]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: "Work", kind: "client" }, { id: foreignSpace, org_id: foreign, name: "Foreign", kind: "client" }]));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: uid }));
    const list = (await admin.from("task_lists").select("id").eq("space_id", space).single()).data;
    const todo = (await admin.from("task_statuses").select("id").eq("space_id", space).eq("category", "todo").single()).data;
    if (!list || !todo) throw new Error("Defaults missing");
    const base = { orgId: org, spaceId: space, listId: list.id, statusId: todo.id, title: "<b>Task</b>", dueDate: "2026-11-03" };
    const visible = await command("task_create", { ...base, clientVisible: true }); ok(visible);
    const hidden = await command("task_create", { ...base, clientVisible: false }); ok(hidden);
    const tid = (visible.data as { id: string }).id, hid = (hidden.data as { id: string }).id;
    expect((await client.from("tasks").select("title").eq("id", tid).single()).data?.title).toBe("Task");
    deny(await client.from("tasks").update({ title: "forged" }).eq("id", tid));
    deny(await command("assignees", { taskId: tid, userIds: [other] }));
    deny(await command("comment_add", { taskId: tid, body: "bad mention", mentions: [other] }));
    ok(await command("assignees", { taskId: tid, userIds: [uid] }));
    ok(await command("comment_add", { taskId: tid, body: "Internal", internal: true }));
    ok(await command("comment_add", { taskId: tid, body: "Visible", internal: false }));
    const foreignList = (await admin.from("task_lists").select("id").eq("space_id", foreignSpace).single()).data;
    if (!foreignList) throw new Error("Foreign defaults missing");
    deny(await command("task_move", { taskId: tid, listId: foreignList.id, position: 0 }));
    expect((await client.from("tasks").select("id").eq("org_id", foreign)).data).toEqual([]);
    const channel = crypto.randomUUID();
    ok(await admin.from("channels").insert({ id: channel, org_id: org, space_id: space, name: "work-convert", kind: "public", created_by: uid }));
    const sent = await client.rpc("chat_command", { _action: "send", _data: { channelId: channel, body: "Convert me" } }); ok(sent);
    const msg = (await client.from("messages").select("id").eq("channel_id", channel).single()).data;
    if (!msg) throw new Error("Message missing");
    ok(await command("message_to_task", { ...base, messageId: msg.id }));
    deny(await command("message_to_task", { ...base, orgId: foreign, spaceId: foreignSpace, listId: foreignList.id, messageId: msg.id }));
    const ticket = await client.rpc("work_file_command", { _action: "upload", _data: { taskId: tid, name: "test.txt", mime: "text/plain", size: 5 } }); ok(ticket);
    const path = (ticket.data as { path: string }).path; objects.push(path);
    ok(await client.storage.from("workspace-files").upload(path, new Blob(["hello"], { type: "text/plain" })));
    ok(await client.rpc("work_file_command", { _action: "attach", _data: { taskId: tid, path } }));
    deny(await client.rpc("work_file_command", { _action: "attach", _data: { taskId: hid, path } }));
    const signed = await client.storage.from("workspace-files").createSignedUrl(path, 600); ok(signed);
    const token = signed.data?.signedUrl.split("token=")[1]; if (!token) throw new Error("URL missing");
    const claims = JSON.parse(Buffer.from(decodeURIComponent(token).split(".")[1] ?? "", "base64url").toString());
    expect(claims.exp - claims.iat).toBe(600);
    for (const role of ["member", "manager", "admin", "owner"] as const) {
      ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
      ok(await command("task_update", { taskId: tid, title: role }));
      // Exercise both heterogeneous trigger branches as a real member too.
      ok(await command("assignees", { taskId: tid, userIds: [uid] }));
      expect((await client.from("task_assignees").select("user_id").eq("task_id", tid)).data).toEqual([{ user_id: uid }]);
      ok(await command("watchers", { taskId: tid, userIds: [uid] }));
      expect((await client.from("task_watchers").select("user_id").eq("task_id", tid)).data).toEqual([{ user_id: uid }]);
      const status = await command("status_save", { orgId: org, spaceId: space, name: "Active", color: "blue", category: "active" });
      if (role === "member") deny(status); else ok(status);
      const current = (await client.from("tasks").select("client_visible").eq("id", tid).single()).data?.client_visible;
      const toggle = await command("task_update", { taskId: tid, clientVisible: !current });
      if (role === "member") { deny(toggle); deny(await command("task_create", { ...base, clientVisible: true })); }
      else {
        ok(toggle); ok(await command("task_update", { taskId: tid, clientVisible: true }));
        const log = (await client.from("task_activity").select("kind,from,to").eq("task_id", tid).eq("kind", "client_visible")).data ?? [];
        expect(log.length).toBeGreaterThan(0);
        expect(log.every(r => typeof r.to === "boolean")).toBe(true);
      }
    }
    deny(await command("status_save", { orgId: org, spaceId: space, statusId: todo.id, name: "Not todo", color: "blue", category: "active" }));
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", uid));
    expect((await client.from("tasks").select("id").in("id", [tid, hid])).data).toEqual([{ id: tid }]);
    expect((await client.from("task_comments").select("body").eq("task_id", tid)).data).toEqual([{ body: "Visible" }]);
    deny(await command("task_update", { taskId: tid, title: "Guest edit" }));
    ok(await command("comment_add", { taskId: tid, body: "Guest comment", internal: true }));
    expect((await client.from("task_comments").select("internal").eq("body", "Guest comment")).data).toEqual([{ internal: false }]);
    deny(await command("assignees", { taskId: tid, userIds: [uid] }));
    // Even an owner cannot assign a guest with valid space access.
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", other));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: other }));
    ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));
    const guestAssignment = await command("assignees", { taskId: tid, userIds: [other] });
    expect(guestAssignment.error?.message).toMatch(/guests cannot be assigned|Assignee needs space access/i);
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", uid));
    deny(await command("message_to_task", { ...base, messageId: msg.id }));
    ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));
    ok(await command("archiveTask" === "archiveTask" ? "task_archive" : "", { taskId: tid }));
    deny(await command("comment_add", { taskId: tid, body: "Archived" }));
    for (const [action, limit] of [["work_write", 60], ["work_comment", 20]] as const) {
      const subject = `work-fixture:${org}:${action}`;
      const results = await Promise.all(Array.from({ length: limit }, () => admin.rpc("consume_rate_limit", { _subject: subject, _action: action, _limit: limit, _window_seconds: 60 })));
      results.forEach(r => expect(r.data).toMatchObject({ allowed: true }));
      expect((await admin.rpc("consume_rate_limit", { _subject: subject, _action: action, _limit: limit, _window_seconds: 60 })).data).toMatchObject({ allowed: false });
      ok(await admin.from("rate_limits").delete().eq("subject", subject));
    }
  } finally {
    if (objects.length) ok(await admin.storage.from("workspace-files").remove(objects));
    // Delete assignments while their task still exists: the existing DELETE
    // activity trigger requires a live parent (organization cascade does not).
    const fixtureTasks = (await admin.from("tasks").select("id").in("org_id", [org, foreign])).data ?? [];
    if (fixtureTasks.length) ok(await admin.from("task_assignees").delete().in("task_id", fixtureTasks.map(t => t.id)));
    ok(await admin.from("orgs").delete().in("id", [org, foreign]));
    expect((await admin.from("orgs").select("id").in("id", [org, foreign])).data).toEqual([]);
    ok(await admin.from("rate_limits").delete().like("subject", `work-fixture:${org}:%`));
  }
}, 120000);
it.skipIf(!session)("live getTasks counts subtasks without a tasks self-embed", async () => {
  if (!session) throw new Error("Session required");
  const { loadTaskPage } = await import("../work-reads");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const uid = s.user.id, org = crypto.randomUUID(), space = crypto.randomUUID();
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const command = (action: string, data: Json) => client.rpc("work_command", { _action: action, _data: data });
  try {
    ok(await admin.from("orgs").insert({ id: org, name: "work-subtask-fixture", created_by: uid }));
    ok(await admin.from("members").insert({ org_id: org, user_id: uid, email: "work@example.invalid", role: "member" }));
    ok(await admin.from("spaces").insert({ id: space, org_id: org, name: "Subtasks", kind: "team" }));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: uid }));
    const list = (await admin.from("task_lists").select("id").eq("space_id", space).single()).data;
    const todo = (await admin.from("task_statuses").select("id").eq("space_id", space).eq("category", "todo").single()).data;
    if (!list || !todo) throw new Error("Defaults missing");
    const base = { orgId: org, spaceId: space, listId: list.id, statusId: todo.id };
    const parent = await command("task_create", { ...base, title: "Parent" }); ok(parent);
    const lone = await command("task_create", { ...base, title: "Lone" }); ok(lone);
    const pid = (parent.data as { id: string }).id, lid = (lone.data as { id: string }).id;
    ok(await command("task_create", { ...base, title: "Child one", parentId: pid }));
    ok(await command("task_create", { ...base, title: "Child two", parentId: pid }));
    const top = await loadTaskPage(client, { orgId: org, spaceId: space, listId: list.id, parentId: null, limit: 100 });
    expect(top.rows.map(r => [r.id, r.subtask_count]).sort()).toEqual([[lid, 0], [pid, 2]].sort());
    const children = await loadTaskPage(client, { orgId: org, spaceId: space, parentId: pid, limit: 100 });
    expect(children.rows.map(r => r.title).sort()).toEqual(["Child one", "Child two"]);
    // Archived subtasks no longer count.
    ok(await command("task_archive", { taskId: children.rows[0]!.id }));
    const after = await loadTaskPage(client, { orgId: org, spaceId: space, listId: list.id, parentId: null, limit: 100 });
    expect(after.rows.find(r => r.id === pid)?.subtask_count).toBe(1);
  } finally {
    const fixtureTasks = (await admin.from("tasks").select("id").eq("org_id", org)).data ?? [];
    if (fixtureTasks.length) ok(await admin.from("task_assignees").delete().in("task_id", fixtureTasks.map(t => t.id)));
    ok(await admin.from("orgs").delete().eq("id", org));
    expect((await admin.from("orgs").select("id").eq("id", org)).data).toEqual([]);
  }
}, 120000);
