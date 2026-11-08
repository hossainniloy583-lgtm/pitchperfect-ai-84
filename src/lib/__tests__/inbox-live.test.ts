import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
const NOTIFICATION_COLUMNS = ["actor_id", "archived_at", "created_at", "dedupe_key", "id", "kind", "org_id", "read_at", "space_id", "subject_id", "subject_type", "user_id"];

it.skipIf(!session)("live inbox: fan-out rules, owner-only rows, due job, search scope, profiles, isolation", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const { runSearch } = await import("../search-core");
  const { loadPeople } = await import("../people.server");
  const uid = s.user.id, other = crypto.randomUUID(), guest = crypto.randomUUID(), outsider = crypto.randomUUID();
  const org = crypto.randomUUID(), foreign = crypto.randomUUID(), space = crypto.randomUUID(), teamSpace = crypto.randomUUID(), foreignSpace = crypto.randomUUID();
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const deny = (r: { error: unknown }, pattern?: RegExp) => { expect(r.error).toBeTruthy(); if (pattern) expect((r.error as { message: string }).message).toMatch(pattern); };
  const work = (action: string, data: Record<string, unknown>) => client.rpc("work_command", { _action: action, _data: data as Json });
  const notes = async (user: string, kind?: string) => {
    let q = admin.from("notifications").select("*").eq("org_id", org).eq("user_id", user);
    if (kind) q = q.eq("kind", kind);
    return (await q).data ?? [];
  };
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const resetLimits = () => admin.from("rate_limits").delete().eq("subject", uid).in("action", ["workspace_search", "inbox_write", "profile_write"]);
  const ownProfile = (await admin.from("workspace_profiles").select("*").eq("user_id", uid).maybeSingle()).data;
  const ownSettings = (await admin.from("notification_settings").select("*").eq("user_id", uid).maybeSingle()).data;
  const avatarPath = `${uid}/avatar`;
  try {
    await resetLimits();
    ok(await admin.from("orgs").insert([{ id: org, name: "inbox-3b-fixture", created_by: uid }, { id: foreign, name: "inbox-3b-foreign-fixture", created_by: outsider }]));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "me@example.invalid", role: "owner" },
      { org_id: org, user_id: other, email: "other@example.invalid", role: "member" },
      { org_id: org, user_id: guest, email: "guest@example.invalid", role: "guest" },
      { org_id: org, user_id: outsider, email: "outsider@example.invalid", role: "member" },
      { org_id: foreign, user_id: outsider, email: "outsider@example.invalid", role: "owner" },
    ]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: "Client", kind: "client" }, { id: teamSpace, org_id: org, name: "Team", kind: "team" }, { id: foreignSpace, org_id: foreign, name: "Foreign", kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: uid }, { org_id: org, space_id: space, user_id: other }, { org_id: org, space_id: space, user_id: guest }, { org_id: org, space_id: teamSpace, user_id: outsider }]));
    const general = (await admin.from("channels").select("id").eq("org_id", org).eq("name", "general").single()).data;
    if (!general) throw new Error("General channel missing");
    ok(await admin.from("channel_members").insert([{ channel_id: general.id, org_id: org, user_id: uid }, { channel_id: general.id, org_id: org, user_id: other }]));
    const post = async (channel: string, author: string, body: string, mentions: string[] = [], parent?: string) => {
      const r = await admin.from("messages").insert({ org_id: org, channel_id: channel, author_id: author, body, mentions, ...(parent ? { parent_id: parent } : {}) }).select("id").single();
      ok(r); return (r.data as { id: string }).id;
    };
    const setNotify = async (channel: string, notify: "all" | "mentions" | "none") => ok(await admin.from("channel_members").update({ notify }).eq("channel_id", channel).eq("user_id", uid));

    // Mention: the recipient gets an id-only row; the actor is never notified about themselves.
    const mentionMsg = await post(general.id, other, "Hello @me", [uid]);
    const mine = await notes(uid, "mention");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ subject_type: "message", subject_id: mentionMsg, actor_id: other });
    expect(Object.keys(mine[0] ?? {}).sort()).toEqual(NOTIFICATION_COLUMNS);
    await post(general.id, uid, "Note to self @me", [uid]);
    expect(await notes(uid, "mention")).toHaveLength(1);

    // Channel levels: none mutes, mentions lets only @mentions through, all includes DMs and thread replies.
    await setNotify(general.id, "none");
    await post(general.id, other, "Muted @me", [uid]);
    expect(await notes(uid, "mention")).toHaveLength(1);
    await setNotify(general.id, "mentions");
    await post(general.id, other, "Through @me", [uid]);
    expect(await notes(uid, "mention")).toHaveLength(2);
    const root = await post(general.id, uid, "Thread root");
    await post(general.id, other, "Reply without mention", [], root);
    expect(await notes(uid, "thread_reply")).toHaveLength(0);
    await setNotify(general.id, "all");
    const reply = await post(general.id, other, "Reply two", [], root);
    expect((await notes(uid, "thread_reply")).map(n => n.subject_id)).toEqual([reply]);
    const dm = crypto.randomUUID();
    ok(await admin.from("channels").insert({ id: dm, org_id: org, name: "dm-fixture", kind: "dm", created_by: uid, dm_key: [uid, other].sort().join(":") }));
    ok(await admin.from("channel_members").insert([{ channel_id: dm, org_id: org, user_id: uid, notify: "mentions" }, { channel_id: dm, org_id: org, user_id: other, notify: "all" }]));
    await post(dm, other, "DM while on mentions");
    expect(await notes(uid, "dm")).toHaveLength(0);
    await setNotify(dm, "all");
    const dmMsg = await post(dm, other, "DM while on all");
    expect((await notes(uid, "dm")).map(n => n.subject_id)).toEqual([dmMsg]);

    // No notification without read access: a private channel the recipient is not in.
    const priv = crypto.randomUUID();
    ok(await admin.from("channels").insert({ id: priv, org_id: org, name: "private-fixture", kind: "private", created_by: other }));
    ok(await admin.from("channel_members").insert({ channel_id: priv, org_id: org, user_id: other }));
    const secret = await post(priv, other, "Secret");
    expect((await admin.rpc("inbox_user_can_read", { _user: uid, _type: "message", _id: secret })).data).toBe(false);
    expect((await admin.rpc("inbox_notify", { _org: org, _user: uid, _kind: "mention", _type: "message", _subject: secret, _actor: other, _space: null as unknown as string, _key: "fixture:secret" })).data).toBe(false);
    expect((await notes(uid)).some(n => n.subject_id === secret)).toBe(false);

    // Tasks (uid is owner while creating): assignment, comments, watchers, status, guest scoping.
    const list = (await admin.from("task_lists").select("id").eq("space_id", space).single()).data;
    const statuses = (await admin.from("task_statuses").select("id,category").eq("space_id", space)).data ?? [];
    const todo = statuses.find(x => x.category === "todo"), active = statuses.find(x => x.category !== "todo" && x.category !== "done");
    if (!list || !todo || !active) throw new Error("Task defaults missing");
    const today = new Date().toISOString().slice(0, 10);
    const base = { orgId: org, spaceId: space, listId: list.id, statusId: todo.id };
    const visible = await work("task_create", { ...base, title: "Zebra visible task", clientVisible: true, dueDate: today }); ok(visible);
    const hidden = await work("task_create", { ...base, title: "Zebra hidden task", description: "100% internal_plan", clientVisible: false }); ok(hidden);
    const tv = (visible.data as { id: string }).id, th = (hidden.data as { id: string }).id;
    ok(await work("assignees", { taskId: tv, userIds: [uid, other] }));
    expect((await notes(other, "task_assigned")).map(n => [n.subject_id, n.actor_id])).toEqual([[tv, uid]]);
    expect(await notes(uid, "task_assigned")).toHaveLength(0);
    ok(await admin.from("task_watchers").insert([{ task_id: tv, user_id: guest }, { task_id: tv, user_id: other }]));
    expect((await admin.rpc("inbox_user_can_read", { _user: guest, _type: "task", _id: th })).data).toBe(false);
    expect((await admin.rpc("inbox_user_can_read", { _user: guest, _type: "task", _id: tv })).data).toBe(true);
    ok(await work("comment_add", { taskId: tv, body: "Internal note", internal: true }));
    ok(await work("comment_add", { taskId: tv, body: "Client-facing note", internal: false }));
    expect(await notes(guest, "task_comment")).toHaveLength(1);
    expect(await notes(other, "task_comment")).toHaveLength(2);
    expect(await notes(uid, "task_comment")).toHaveLength(0);
    ok(await admin.from("notification_settings").insert({ user_id: other, muted_kinds: ["task_comment"] }));
    ok(await work("comment_add", { taskId: tv, body: "After mute", internal: false }));
    expect(await notes(other, "task_comment")).toHaveLength(2);
    ok(await work("task_update", { taskId: tv, statusId: active.id }));
    expect((await notes(other, "task_status")).map(n => [n.subject_id, n.actor_id])).toEqual([[tv, uid]]);
    expect(await notes(guest, "task_status")).toHaveLength(1);

    // Docs: @mention reaches the mentioned person; sharing reaches the client-space guest.
    // Written with the service client (author = uid) so this file never consumes the per-user doc save limit that docs-live asserts.
    const created = await admin.from("space_docs").insert({ org_id: org, space_id: space, title: "Zebra doc", created_by: uid, updated_by: uid, body_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Zebra plan for " }, { type: "mention", attrs: { id: other, label: "Other" } }] }] } }).select("id").single(); ok(created);
    const docId = (created.data as { id: string }).id;
    expect((await notes(other, "doc_mention")).map(n => n.subject_id)).toEqual([docId]);
    expect(await notes(guest, "doc_shared")).toHaveLength(0);
    ok(await admin.from("space_docs").update({ client_visible: true }).eq("id", docId));
    expect((await notes(guest, "doc_shared")).map(n => n.subject_id)).toEqual([docId]);

    // Due reminders: idempotent per task, per person, per local day.
    const firstRun = await admin.rpc("inbox_due_reminders", { _limit: 5000 }); ok(firstRun);
    ok(await admin.rpc("inbox_due_reminders", { _limit: 5000 }));
    expect((await notes(other, "task_due")).filter(n => n.subject_id === tv)).toHaveLength(1);
    expect((await notes(uid, "task_due")).filter(n => n.subject_id === tv)).toHaveLength(1);
    expect((await notes(guest, "task_due"))).toHaveLength(0);

    // Owner-only rows: own rows only, no direct writes, commands touch own rows only.
    await resetLimits();
    const visibleToMe = (await client.from("notifications").select("id,user_id").eq("org_id", org)).data ?? [];
    expect(visibleToMe.length).toBeGreaterThan(0);
    expect(visibleToMe.every(n => n.user_id === uid)).toBe(true);
    const othersRow = (await notes(other))[0];
    if (!othersRow) throw new Error("Expected a row for other");
    deny(await client.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", othersRow.id).select());
    deny(await client.from("notifications").insert({ org_id: org, user_id: uid, kind: "mention", subject_type: "message", subject_id: mentionMsg, dedupe_key: "forged" }));
    deny(await client.from("notifications").delete().eq("user_id", uid).select());
    expect((await client.rpc("inbox_command", { _action: "read", _data: { ids: [othersRow.id] } })).data).toEqual({ updated: 0 });
    expect((await admin.from("notifications").select("read_at").eq("id", othersRow.id).single()).data?.read_at).toBeNull();
    const myFirst = visibleToMe[0]!.id;
    expect((await client.rpc("inbox_command", { _action: "read", _data: { ids: [myFirst] } })).data).toEqual({ updated: 1 });
    expect((await client.rpc("inbox_command", { _action: "archive", _data: { ids: [myFirst] } })).data).toEqual({ updated: 1 });
    ok(await client.rpc("inbox_command", { _action: "read_all", _data: { orgId: org } }));
    expect((await notes(uid)).every(n => n.read_at)).toBe(true);
    deny(await client.rpc("inbox_command", { _action: "settings", _data: { mutedKinds: ["bogus"] } }), /Unknown notification kind/);
    ok(await client.rpc("inbox_command", { _action: "settings", _data: { mutedKinds: ["task_due"], quietStart: 1320, quietEnd: 480, emailDigest: true } }));
    expect((await client.from("notification_settings").select("muted_kinds,quiet_start,quiet_end,email_digest").single()).data).toEqual({ muted_kinds: ["task_due"], quiet_start: 1320, quiet_end: 480, email_digest: true });
    expect((await client.from("notification_settings").select("user_id").eq("user_id", other)).data).toEqual([]);

    // Losing access hides the notification at display time.
    const dmNote = (await notes(uid, "dm"))[0];
    expect((await client.from("notifications").select("id").eq("id", dmNote!.id)).data).toHaveLength(1);
    ok(await admin.from("channel_members").delete().eq("channel_id", dm).eq("user_id", uid));
    expect((await client.from("notifications").select("id").eq("id", dmNote!.id)).data).toEqual([]);

    // Search: RLS-scoped as member, then as guest; LIKE escaping; rate limit.
    await setRole("member");
    await resetLimits();
    const asMember = await runSearch(client, uid, { orgId: org, q: "Zebra" });
    expect(asMember.tasks.map(t => t.id).sort()).toEqual([tv, th].sort());
    expect(asMember.docs.map(d => d.id)).toEqual([docId]);
    expect(asMember.messages.some(m => m.id === secret)).toBe(false);
    expect((await runSearch(client, uid, { orgId: org, q: "%" })).tasks.map(t => t.id)).toEqual([th]);
    expect((await runSearch(client, uid, { orgId: org, q: "_" })).tasks.map(t => t.id)).toEqual([th]);
    expect((await runSearch(client, uid, { orgId: org, q: "0%" })).tasks.map(t => t.id)).toEqual([th]);
    expect((await runSearch(client, uid, { orgId: org, q: "zz%zz" })).tasks).toEqual([]);
    expect(await runSearch(client, uid, { orgId: foreign, q: "Zebra" })).toEqual({ messages: [], tasks: [], docs: [], people: [] });
    await setRole("guest");
    await resetLimits();
    const asGuest = await runSearch(client, uid, { orgId: org, q: "Zebra" });
    expect(asGuest.tasks.map(t => t.id)).toEqual([tv]);
    expect(asGuest.docs.map(d => d.id)).toEqual([docId]);
    expect(asGuest.messages).toEqual([]);
    const people = await runSearch(client, uid, { orgId: org, q: "example" });
    expect(people.people).toEqual([]);
    // The limiter uses fixed one-minute windows; start early in a window so the 31 calls can't straddle a reset.
    const second = new Date().getUTCSeconds();
    if (second > 25) await new Promise(resolve => setTimeout(resolve, (61 - second) * 1000));
    await resetLimits();
    for (let i = 0; i < 30; i++) ok(await client.rpc("search_rate_check"));
    deny(await client.rpc("search_rate_check"), /rate limit/i);
    await resetLimits();

    // Profiles: owner-only writes, guest visibility limited to the client space, no emails for guests.
    ok(await admin.from("workspace_profiles").upsert([{ user_id: other, display_name: "Other Person", title: "Designer", timezone: "Europe/London" }, { user_id: outsider, display_name: "Out Sider", title: null, timezone: "UTC" }, { user_id: guest, display_name: "Guest Person", title: null, timezone: "UTC" }]));
    ok(await client.rpc("profile_command", { _action: "save", _data: { displayName: "Fixture Me", title: "Lead", timezone: "Asia/Dhaka", statusEmoji: "🌴", statusText: "Away", statusExpiresAt: new Date(Date.now() + 3600_000).toISOString() } }));
    deny(await client.rpc("profile_command", { _action: "save", _data: { timezone: "Mars/Olympus" } }), /timezone/);
    deny(await client.rpc("profile_command", { _action: "save", _data: { statusEmoji: "abc" } }), /emoji/);
    deny(await client.from("workspace_profiles").update({ display_name: "forged" }).eq("user_id", other).select());
    deny(await client.from("workspace_profiles").insert({ user_id: crypto.randomUUID(), display_name: "forged" }));
    expect((await client.from("workspace_profiles").select("user_id").in("user_id", [other, outsider, guest]).order("user_id")).data?.map(r => r.user_id).sort()).toEqual([other, guest].sort());
    expect((await client.from("members").select("user_id,email").eq("org_id", org)).data).toEqual([{ user_id: uid, email: "me@example.invalid" }]);
    const guestPeople = await loadPeople(client, org, uid);
    expect(guestPeople.every(p => p.email === null)).toBe(true);
    expect(guestPeople.find(p => p.id === other)?.name).toBe("Other Person");
    expect(guestPeople.some(p => p.id === outsider)).toBe(false);
    await setRole("member");
    const memberPeople = await loadPeople(client, org, uid);
    expect(memberPeople.find(p => p.id === outsider)).toMatchObject({ name: "Out Sider", email: "outsider@example.invalid" });
    expect(memberPeople.find(p => p.id === uid)).toMatchObject({ name: "Fixture Me", timezone: "Asia/Dhaka", status: { emoji: "🌴", text: "Away" } });
    expect((await client.from("workspace_profiles").select("user_id").eq("user_id", crypto.randomUUID())).data).toEqual([]);

    // Avatar storage: clients cannot write the bucket; the server-stored file is recorded and readable by teammates.
    deny(await client.storage.from("profile-avatars").upload(avatarPath, new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }), { upsert: true }));
    deny(await client.rpc("profile_command", { _action: "avatar", _data: {} }), /missing/);
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), c => c.charCodeAt(0));
    ok(await admin.storage.from("profile-avatars").upload(avatarPath, png, { contentType: "image/png", upsert: true }));
    ok(await client.rpc("profile_command", { _action: "avatar", _data: {} }));
    ok(await client.storage.from("profile-avatars").createSignedUrl(avatarPath, 600));
    deny(await client.storage.from("profile-avatars").createSignedUrl(`${outsider}/avatar`, 600));

    // Cross-org isolation: no rows for non-members, nothing readable in a foreign org.
    expect((await admin.rpc("inbox_notify", { _org: foreign, _user: uid, _kind: "mention", _type: "message", _subject: mentionMsg, _actor: outsider, _space: null as unknown as string, _key: "fixture:foreign" })).data).toBe(false);
    expect((await client.from("notifications").select("id").eq("org_id", foreign)).data).toEqual([]);
    expect((await client.from("workspace_profiles").select("user_id").eq("user_id", outsider)).data).toEqual([{ user_id: outsider }]);
    ok(await admin.from("members").delete().eq("org_id", org).eq("user_id", outsider));
    expect((await client.from("workspace_profiles").select("user_id").eq("user_id", outsider)).data).toEqual([]);
  } finally {
    await admin.storage.from("profile-avatars").remove([avatarPath]);
    const fixtureTasks = (await admin.from("tasks").select("id").in("org_id", [org, foreign])).data ?? [];
    if (fixtureTasks.length) await admin.from("task_assignees").delete().in("task_id", fixtureTasks.map(t => t.id));
    ok(await admin.from("orgs").delete().in("id", [org, foreign]));
    expect((await admin.from("orgs").select("id").in("id", [org, foreign])).data).toEqual([]);
    expect((await admin.from("notifications").select("id").in("org_id", [org, foreign])).data).toEqual([]);
    ok(await admin.from("workspace_profiles").delete().in("user_id", [other, outsider, guest]));
    ok(await admin.from("notification_settings").delete().in("user_id", [uid, other]));
    if (ownSettings) ok(await admin.from("notification_settings").upsert(ownSettings));
    if (ownProfile) ok(await admin.from("workspace_profiles").upsert(ownProfile));
    else ok(await admin.from("workspace_profiles").delete().eq("user_id", uid));
    await resetLimits();
  }
}, 180000);
