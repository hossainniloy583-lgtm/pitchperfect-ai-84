import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

// Live checks against the real database for Phase 4b: opt-in sharing, previews, the personal brief and the Agency move.
// No network fetch and no model call happen here: previews use a stub fetcher and the brief uses stub guard/pipeline.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

it.skipIf(!session)("live 4b: opt-in sharing cards, link previews, Rover DM brief, Agency move", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const { previewMessage } = await import("../link-preview.server");
  const { sendWorkspaceBrief } = await import("../workspace-brief.server");
  const { moveClientWorkspace, assertWorkspaceEditable } = await import("../agency-move.server");
  const { GuardrailStop } = await import("../agents/guardrails.server");

  const startedAt = new Date().toISOString();
  const uid = s.user.id, other = crypto.randomUUID(), guest = crypto.randomUUID(), outsider = crypto.randomUUID();
  const org = crypto.randomUUID(), foreign = crypto.randomUUID(), space = crypto.randomUUID(), clientSpace = crypto.randomUUID();
  const clientCh = crypto.randomUUID(), guestCh = crypto.randomUUID(), dm = crypto.randomUUID(), archivedCh = crypto.randomUUID(), foreignCh = crypto.randomUUID();
  const prospect = crypto.randomUUID(), ws = crypto.randomUUID(), verification = crypto.randomUUID();
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const cmd = (action: string, data: Record<string, unknown>) => client.rpc("connect_command", { _action: action, _data: data as never });
  const shareBefore = (await admin.from("update_shares").select("*").eq("user_id", uid).maybeSingle()).data;
  const notifyBefore = (await admin.from("notification_settings").select("daily_brief").eq("user_id", uid).maybeSingle()).data;
  const limits = () => Promise.all([admin.from("rate_limits").delete().eq("subject", uid).in("action", ["connect_write", "chat_send", "chat_react", "write"]), admin.from("rate_limits").delete().eq("subject", `org:${org}`)]);
  const cards = async () => ((await admin.from("messages").select("id, body, card, author_kind, author_id, agent_id").eq("org_id", org).eq("author_kind", "system").order("created_at")).data ?? []);
  const move = async (status: string) => ok(await client.from("prospects").update({ status, stage_changed_at: new Date().toISOString() }).eq("id", prospect));
  try {
    await limits();
    await admin.from("update_shares").delete().eq("user_id", uid);
    ok(await admin.from("orgs").insert([{ id: org, name: "connect-4b-fixture", created_by: uid }, { id: foreign, name: "connect-4b-foreign-fixture", created_by: outsider }]));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "me@example.invalid", role: "owner" },
      { org_id: org, user_id: other, email: "other@example.invalid", role: "member" },
      { org_id: org, user_id: guest, email: "guest@example.invalid", role: "guest" },
      { org_id: foreign, user_id: outsider, email: "outsider@example.invalid", role: "owner" },
    ]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: "Team", kind: "team" }, { id: clientSpace, org_id: org, name: "Client", kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: uid }, { org_id: org, space_id: space, user_id: other }, { org_id: org, space_id: clientSpace, user_id: guest }, { org_id: org, space_id: clientSpace, user_id: uid }]));
    const general = (await admin.from("channels").select("id").eq("org_id", org).eq("name", "general").single()).data!;
    const foreignGeneral = (await admin.from("channels").select("id").eq("org_id", foreign).eq("name", "general").maybeSingle()).data;
    ok(await admin.from("channel_members").upsert([{ channel_id: general.id, org_id: org, user_id: uid }, { channel_id: general.id, org_id: org, user_id: other }], { onConflict: "channel_id,user_id", ignoreDuplicates: true }));
    ok(await admin.from("channels").insert([
      { id: guestCh, org_id: org, space_id: clientSpace, name: "with-guest", kind: "private", created_by: uid },
      { id: clientCh, org_id: org, space_id: clientSpace, name: "client-updates", kind: "private", created_by: uid },
      { id: dm, org_id: org, name: "dm-fixture", kind: "dm", dm_key: [uid, other].sort().join(":"), created_by: uid },
      { id: archivedCh, org_id: org, name: "old", kind: "public", created_by: uid, archived_at: new Date().toISOString() },
      { id: foreignCh, org_id: foreign, name: "theirs", kind: "public", created_by: outsider },
    ]));
    ok(await admin.from("channel_members").insert([
      { channel_id: guestCh, org_id: org, user_id: uid }, { channel_id: guestCh, org_id: org, user_id: guest }, { channel_id: clientCh, org_id: org, user_id: uid },
      { channel_id: dm, org_id: org, user_id: uid }, { channel_id: dm, org_id: org, user_id: other },
      { channel_id: archivedCh, org_id: org, user_id: uid }, { channel_id: foreignCh, org_id: foreign, user_id: outsider },
    ]));
    ok(await admin.from("prospects").insert({ id: prospect, user_id: uid, business_name: "Share Fixture Co", industry: "Test", notes: "SECRET NOTE", status: "New", website: "https://secret.example" }));
    ok(await admin.from("deals").insert({ user_id: uid, prospect_id: prospect, title: "Fixture deal", value: 4321, currency: "USD" }));

    // ---------- 1. Sharing is opt-in, per person ----------
    await move("Contacted");
    expect(await cards()).toHaveLength(0);
    for (const bad of [guestCh, dm, archivedCh, foreignCh, ...(foreignGeneral ? [foreignGeneral.id] : [])]) {
      const r = await cmd("share_set", { channelId: bad, events: ["stage_changed"] });
      expect(r.error?.message).toMatch(/no guests/);
    }
    expect((await cmd("share_set", { channelId: general.id, events: ["stage_changed", "nope"] })).error?.message).toMatch(/Unknown update/);
    ok(await cmd("share_set", { channelId: general.id, events: ["stage_changed", "deal_won", "reply_received", "court_verdict"], includeDealValue: false }));
    // Only the owner's share settings are readable.
    ok(await admin.from("update_shares").insert({ user_id: other, org_id: org, channel_id: general.id, events: ["stage_changed"], enabled: true }));
    expect(((await client.from("update_shares").select("user_id")).data ?? []).map(r => r.user_id)).toEqual([uid]);
    for (const t of ["update_share_log", "link_preview_cache", "workspace_brief_log"] as const) expect(((await client.from(t).select("*").limit(1)).data ?? []).length).toBe(0);

    await move("Reviewed");
    let list = await cards();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ author_kind: "system", author_id: null, agent_id: "pipeline_updates", body: "Share Fixture Co moved to Reviewed" });
    expect(list[0]!.card).toMatchObject({ type: "pipeline_update", event: "stage_changed", owner_id: uid, prospect_id: prospect, company: "Share Fixture Co", stage: "Reviewed" });
    const leaks = /SECRET|secret\.example|4321|@example/;
    expect(JSON.stringify(list)).not.toMatch(leaks);
    // No change, no card; the owner's own update is never blocked.
    ok(await client.from("prospects").update({ notes: "SECRET NOTE 2" }).eq("id", prospect));
    expect(await cards()).toHaveLength(1);
    // deal_lost was not ticked.
    await move("Lost");
    expect(await cards()).toHaveLength(1);
    await move("Won");
    list = await cards();
    expect(list).toHaveLength(2);
    expect(list[1]!.card).toMatchObject({ event: "deal_won" });
    expect(JSON.stringify(list[1])).not.toMatch(/4321|deal_value/);
    ok(await cmd("share_set", { channelId: general.id, events: ["stage_changed", "deal_won", "reply_received", "court_verdict"], includeDealValue: true }));
    await move("Contacted");
    await move("Won");
    list = await cards();
    expect(list).toHaveLength(4);
    expect(list[3]!.card).toMatchObject({ event: "deal_won", deal_value: 4321, currency: "USD" });
    ok(await admin.from("prospect_activities").insert({ user_id: uid, prospect_id: prospect, kind: "reply", detail: "SECRET reply body", channel: "email" }));
    list = await cards();
    expect(list).toHaveLength(5);
    expect(list[4]).toMatchObject({ body: "Reply received: Share Fixture Co" });
    ok(await admin.from("verifications").insert({ id: verification, user_id: uid, prospect_id: prospect, source_kind: "outreach_message", source_id: crypto.randomUUID(), kind: "email", body_hash: "fixture", verdict: "pass_with_warnings" }));
    list = await cards();
    expect(list).toHaveLength(6);
    expect(list[5]!.card).toMatchObject({ event: "court_verdict", verdict: "pass_with_warnings" });
    expect(JSON.stringify(list.map(m => m.body))).not.toMatch(/SECRET|@/);

    // A guest joining or archiving the channel stops cards; the pipeline action still succeeds.
    ok(await cmd("share_set", { channelId: clientCh, events: ["stage_changed"] }));
    await move("Reviewed");
    expect(await cards()).toHaveLength(7);
    ok(await admin.from("channel_members").insert({ channel_id: clientCh, org_id: org, user_id: guest }));
    await move("Contacted");
    expect(await cards()).toHaveLength(7);
    ok(await cmd("share_set", { channelId: general.id, events: ["stage_changed", "deal_won", "reply_received", "court_verdict"] }).then(r => ({ error: r.error?.message.match(/no guests/) ? null : r.error })));
    ok(await admin.from("update_shares").update({ channel_id: general.id }).eq("user_id", uid));
    ok(await admin.from("channels").update({ archived_at: new Date().toISOString() }).eq("id", general.id));
    await move("Reviewed");
    expect(await cards()).toHaveLength(7);
    ok(await admin.from("channels").update({ archived_at: null }).eq("id", general.id));
    // Daily cap of 30.
    const used = (await admin.from("update_share_log").select("dedupe_key", { count: "exact", head: true }).eq("user_id", uid).gte("created_at", new Date(new Date().toISOString().slice(0, 10)).toISOString())).count ?? 0;
    ok(await admin.from("update_share_log").insert(Array.from({ length: Math.max(0, 30 - used) }, (_, i) => ({ user_id: uid, dedupe_key: `fixture-cap-${prospect}-${i}` }))));
    await move("Contacted");
    expect(await cards()).toHaveLength(7);
    ok(await admin.from("update_share_log").delete().eq("user_id", uid).like("dedupe_key", `fixture-cap-${prospect}-%`));
    await move("Reviewed");
    expect(await cards()).toHaveLength(8);
    // Turning it off stops everything.
    ok(await cmd("share_off", {}));
    await move("Contacted");
    expect(await cards()).toHaveLength(8);

    // ---------- 2. Link previews ----------
    await limits();
    const base = `https://example.com/fixture-${prospect}`;
    const preview = { url: `${base}/a`, title: "Example <b>A</b>", description: "d", site_name: "Example", image_url: null };
    let fetches = 0;
    const fetchPreview = async () => { fetches++; return { ok: true as const, preview: { ...preview, title: "Example A" } }; };
    ok(await client.rpc("chat_command", { _action: "send", _data: { channelId: general.id, body: `see ${base}/a and ${base}/b and ${base}/c`, mentions: [] } as never }));
    const mine = (await admin.from("messages").select("id").eq("channel_id", general.id).eq("author_id", uid).order("created_at", { ascending: false }).limit(1).single()).data!;
    const deps = { admin, fetchPreview };
    const first = await previewMessage(client, uid, mine.id, deps);
    expect(first.state).toBe("done");
    expect(first.previews).toHaveLength(2);
    expect(fetches).toBe(2);
    const stored = (await admin.from("messages").select("link_previews").eq("id", mine.id).single()).data!;
    expect(stored.link_previews).toHaveLength(2);
    await expect(previewMessage(client, other, mine.id, deps)).rejects.toThrow();
    // Only the author can remove; once removed it stays removed.
    const theirs = (await admin.from("messages").insert({ org_id: org, channel_id: general.id, author_id: other, author_kind: "user", body: "https://example.com/z" }).select("id").single()).data!;
    expect((await cmd("remove_preview", { messageId: theirs.id })).error?.message).toMatch(/author/);
    ok(await cmd("remove_preview", { messageId: mine.id }));
    expect((await admin.from("messages").select("link_previews, previews_removed").eq("id", mine.id).single()).data).toEqual({ link_previews: [], previews_removed: true });
    expect((await previewMessage(client, uid, mine.id, deps)).state).toBe("removed");
    // Org switch: members cannot change it, owners can; disabled means nothing is fetched.
    ok(await admin.from("members").update({ role: "member" }).eq("org_id", org).eq("user_id", uid));
    expect((await cmd("org_settings", { orgId: org, linkPreviews: false })).error?.message).toMatch(/owners and admins/);
    ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));
    ok(await cmd("org_settings", { orgId: org, linkPreviews: false }));
    expect((await client.from("org_settings").select("link_previews").eq("org_id", org).single()).data?.link_previews).toBe(false);
    ok(await client.rpc("chat_command", { _action: "send", _data: { channelId: general.id, body: "again https://example.com/q", mentions: [] } as never }));
    const second = (await admin.from("messages").select("id").eq("channel_id", general.id).eq("author_id", uid).order("created_at", { ascending: false }).limit(1).single()).data!;
    const before = fetches;
    expect((await previewMessage(client, uid, second.id, deps)).state).toBe("disabled");
    expect(fetches).toBe(before);
    expect(((await client.from("org_settings").select("org_id").eq("org_id", foreign)).data ?? []).length).toBe(0);

    // ---------- 3. Personal daily brief in a Rover DM ----------
    // A fresh far-future date key per run (noon UTC stays the same local day in every timezone), so neither the
    // real "today" nor a leftover from an interrupted run can make the first send report already_sent.
    const briefBase = Date.UTC(2040 + Math.floor(Math.random() * 50), Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 20), 12);
    const at = (n: number) => new Date(briefBase + n * 86_400_000);
    const ymd = (n: number) => at(n).toISOString().slice(0, 10);
    const day = ymd(0), now = at(0);
    await admin.from("workspace_brief_log").delete().eq("user_id", uid).gte("brief_date", "2031-01-01");
    const list0 = (await admin.from("task_lists").select("id").eq("space_id", space).limit(1).single()).data!;
    const todo = (await admin.from("task_statuses").select("id").eq("space_id", space).eq("category", "todo").limit(1).single()).data!;
    const mk = async (title: string, due: string, assignee: string) => {
      const t = (await admin.from("tasks").insert({ org_id: org, space_id: space, list_id: list0.id, status_id: todo.id, title, due_date: due, created_by: uid }).select("id").single());
      ok(t); ok(await admin.from("task_assignees").insert({ task_id: t.data!.id, user_id: assignee, assigned_by: uid }));
    };
    await mk("Fixture due today", day, uid);
    await mk("Fixture overdue", ymd(-5), uid);
    await mk("Fixture OTHER private", day, other);
    ok(await admin.from("notifications").insert([
      { org_id: org, user_id: uid, kind: "mention", subject_type: "message", subject_id: mine.id, dedupe_key: `fixture-mention-${org}` },
      { org_id: org, user_id: other, kind: "mention", subject_type: "message", subject_id: mine.id, dedupe_key: `fixture-mention-other-${org}` },
    ]));
    const briefDeps = { admin, now, orgId: org, pipeline: async () => [{ name: "Share Fixture Co", due: `${day}T10:00:00Z` }], guard: async () => undefined };
    const sent = await sendWorkspaceBrief(uid, briefDeps);
    expect(sent.state).toBe("sent");
    const roverDm = (await admin.from("channels").select("id, kind, dm_key").eq("id", sent.channelId!).single()).data!;
    expect(roverDm).toMatchObject({ kind: "dm", dm_key: `rover:${uid}` });
    expect(((await admin.from("channel_members").select("user_id").eq("channel_id", roverDm.id)).data ?? []).map(m => m.user_id)).toEqual([uid]);
    const brief = (await admin.from("messages").select("id, body, author_kind").eq("channel_id", roverDm.id).single()).data!;
    expect(brief.author_kind).toBe("agent");
    expect(brief.body).toContain("Fixture due today");
    expect(brief.body).toContain("Fixture overdue");
    expect(brief.body).toContain("**Unread mentions:** 1");
    expect(brief.body).toContain("Share Fixture Co");
    expect(brief.body).not.toMatch(/OTHER private|SECRET/);
    expect((await sendWorkspaceBrief(uid, briefDeps)).state).toBe("already_sent");
    // Read-only for the user except reactions.
    expect((await client.rpc("chat_command", { _action: "send", _data: { channelId: roverDm.id, body: "hello", mentions: [] } as never })).error?.message).toMatch(/read-only/);
    ok(await client.rpc("chat_command", { _action: "reaction", _data: { messageId: brief.id, emoji: ":thumbsup:" } as never }));
    // Off switch, global pause and guests.
    ok(await cmd("brief", { enabled: false }));
    expect((await sendWorkspaceBrief(uid, { ...briefDeps, now: at(1) })).state).toBe("off");
    ok(await cmd("brief", { enabled: true }));
    expect((await sendWorkspaceBrief(uid, { ...briefDeps, now: at(2), guard: async () => { throw new GuardrailStop("paused", "Paused"); } })).state).toBe("paused");
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", uid));
    expect((await sendWorkspaceBrief(uid, { ...briefDeps, now: at(3) })).state).toBe("no_org");
    ok(await admin.from("members").update({ role: "owner" }).eq("org_id", org).eq("user_id", uid));

    // ---------- 4. Agency client workspace → client space ----------
    ok(await admin.from("client_workspaces").insert({ id: ws, user_id: uid, name: "Fixture Client Co" }));
    const created = "2030-05-01T10:00:00.000Z";
    ok(await admin.from("agency_tasks").insert([
      { user_id: uid, workspace_id: ws, title: "Fixture A todo", status: "todo", created_at: created, due_date: "2031-02-01", completed_at: null },
      { user_id: uid, workspace_id: ws, title: "Fixture B progress", status: "in_progress", created_at: created, due_date: null, completed_at: null },
      { user_id: uid, workspace_id: ws, title: "Fixture C done", status: "done", created_at: created, due_date: null, completed_at: created },
      { user_id: other, workspace_id: ws, title: "Fixture NOT MINE", status: "todo", created_at: created, due_date: null, completed_at: null },
    ]));
    ok(await admin.from("members").update({ role: "member" }).eq("org_id", org).eq("user_id", uid));
    await expect(moveClientWorkspace(client, uid, ws, org, admin)).rejects.toThrow();
    ok(await admin.from("members").update({ role: "manager" }).eq("org_id", org).eq("user_id", uid));
    await expect(moveClientWorkspace(client, uid, ws, foreign, admin)).rejects.toThrow();
    const moved = await moveClientWorkspace(client, uid, ws, org, admin);
    expect(moved.created).toBe(3);
    const copied = (await admin.from("tasks").select("title, created_at, completed_at, due_date, space_id, list_id, task_statuses(category), task_lists(name)").eq("space_id", moved.spaceId).order("title")).data ?? [];
    expect(copied.map(t => t.title)).toEqual(["Fixture A todo", "Fixture B progress", "Fixture C done"]);
    expect(copied.map(t => (t.task_statuses as { category: string } | null)?.category)).toEqual(["todo", "active", "done"]);
    expect(new Set(copied.map(t => (t.task_lists as { name: string } | null)?.name))).toEqual(new Set(["Imported"]));
    expect(copied.every(t => new Date(t.created_at).toISOString() === created)).toBe(true);
    const again = await moveClientWorkspace(client, uid, ws, org, admin);
    expect(again).toMatchObject({ created: 0, spaceId: moved.spaceId });
    expect(((await admin.from("tasks").select("id").eq("space_id", moved.spaceId)).data ?? []).length).toBe(3);
    expect(((await admin.from("space_members").select("user_id").eq("space_id", moved.spaceId)).data ?? []).every(m => m.user_id === uid)).toBe(true);
    await expect(assertWorkspaceEditable(admin, uid, ws)).rejects.toThrow(/read-only/);
  } finally {
    await admin.from("agency_tasks").delete().eq("workspace_id", ws);
    await admin.from("client_workspaces").delete().eq("id", ws);
    await admin.from("verifications").delete().eq("id", verification);
    await admin.from("prospects").delete().eq("id", prospect);
    await admin.from("update_shares").delete().in("user_id", [uid, other]);
    if (shareBefore) await admin.from("update_shares").insert(shareBefore);
    await admin.from("update_share_log").delete().eq("user_id", uid).gte("created_at", startedAt);
    await admin.from("workspace_brief_log").delete().eq("user_id", uid).gte("brief_date", "2031-01-01");
    if (notifyBefore) await admin.from("notification_settings").update({ daily_brief: notifyBefore.daily_brief }).eq("user_id", uid);
    await admin.from("notifications").delete().in("org_id", [org, foreign]);
    await admin.from("link_preview_cache").delete().like("url", `https://example.com/fixture-${prospect}%`);
    const fixtureTasks = (await admin.from("tasks").select("id").in("org_id", [org, foreign])).data ?? [];
    if (fixtureTasks.length) await admin.from("task_assignees").delete().in("task_id", fixtureTasks.map(t => t.id));
    ok(await admin.from("orgs").delete().in("id", [org, foreign]));
    expect((await admin.from("orgs").select("id").in("id", [org, foreign])).data).toEqual([]);
    await limits();
  }
}, 120_000);
