import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);

it.skipIf(!session)("live chat: role/privacy/guest/write/DM/mention/rate/file/search/presence isolation", async () => {
  if (!session) throw new Error("Session required");
  const parsed = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Live test configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${parsed.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const uid = parsed.user.id, other = crypto.randomUUID(), third = crypto.randomUUID(), org = crypto.randomUUID(), foreignOrg = crypto.randomUUID(), space = crypto.randomUUID(), otherSpace = crypto.randomUUID();
  const pub = crypto.randomUUID(), privateId = crypto.randomUUID(), dm = crypto.randomUUID(), foreignCh = crypto.randomUUID();
  const objects: string[] = [];
  const command = (action: string, data: Json) => client.rpc("chat_command", { _action: action, _data: data });
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const denied = (r: { error: unknown }) => expect(r.error).toBeTruthy();
  try {
    ok(await admin.from("orgs").insert([{ id: org, name: "chat-1a-live-fixture", created_by: uid }, { id: foreignOrg, name: "chat-1a-foreign-fixture", created_by: other }]));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: "fixture@example.invalid", role: "owner" }, { org_id: org, user_id: other, email: "other@example.invalid", role: "member" }, { org_id: org, user_id: third, email: "third@example.invalid", role: "member" }, { org_id: foreignOrg, user_id: other, email: "other@example.invalid", role: "owner" }]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: "Client fixture", kind: "client" }, { id: otherSpace, org_id: org, name: "Other client fixture", kind: "client" }]));
    ok(await admin.from("space_members").insert([{ org_id: org, space_id: space, user_id: uid }, { org_id: org, space_id: space, user_id: other }]));
    ok(await admin.from("channels").insert([{ id: pub, org_id: org, space_id: space, name: "public-fixture", kind: "public", created_by: other }, { id: privateId, org_id: org, name: "private-fixture", kind: "private", created_by: other }, { id: dm, org_id: org, name: "dm-fixture", kind: "dm", dm_key: `${other}:${third}`, created_by: other }, { id: foreignCh, org_id: foreignOrg, name: "foreign-fixture", kind: "public", created_by: other }]));
    ok(await admin.from("channel_members").insert([{ org_id: org, channel_id: privateId, user_id: other, role: "admin" }, { org_id: org, channel_id: dm, user_id: other, role: "member" }, { org_id: org, channel_id: dm, user_id: third, role: "member" }]));
    for (const role of ["owner", "admin", "manager", "member"] as const) {
      ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
      expect((await client.from("channels").select("id").eq("id", pub)).data).toEqual([{ id: pub }]);
      expect((await client.from("channels").select("id").in("id", [privateId, dm, foreignCh])).data).toEqual([]);
      denied(await command("send", { channelId: privateId, body: "No private access" }));
      denied(await client.rpc("chat_heartbeat", { _channel: pub, _typing: true }));
    }
    ok(await command("send", { channelId: pub, body: "<b>search-fixture</b>\u0007\nplain", mentions: [] }));
    const messages = await client.from("messages").select("id,body").eq("channel_id", pub); ok(messages);
    const first = messages.data?.[0]; if (!first) throw new Error("Message missing");
    expect(first.body).toBe("search-fixture\nplain");
    denied(await client.from("messages").insert({ org_id: org, channel_id: pub, author_id: other, body: "Forged" }));
    denied(await command("edit", { messageId: first.id, body: "No", mentions: [other] }));
    ok(await command("edit", { messageId: first.id, body: "search-fixture edited", mentions: [uid] }));
    ok(await client.rpc("chat_heartbeat", { _channel: pub, _typing: true }));
    expect((await client.from("chat_presence").select("user_id").eq("channel_id", pub)).data).toEqual([{ user_id: uid }]);
    expect((await client.from("messages").select("id").eq("org_id", foreignOrg).ilike("body", "%fixture%")).data).toEqual([]);
    const otherMessage = crypto.randomUUID(); ok(await admin.from("messages").insert({ id: otherMessage, org_id: org, channel_id: pub, author_id: other, body: "Other author's message" }));
    denied(await command("edit", { messageId: otherMessage, body: "Changed" })); denied(await command("delete", { messageId: otherMessage }));
    ok(await admin.from("members").update({ role: "admin" }).eq("org_id", org).eq("user_id", uid));
    ok(await command("delete", { messageId: otherMessage }));
    const pair1 = await command("dm", { orgId: org, userIds: [other] }); ok(pair1);
    const pair2 = await command("dm", { orgId: org, userIds: [other, uid, other] }); ok(pair2);
    expect((pair1.data as { id: string }).id).toBe((pair2.data as { id: string }).id);
    denied(await command("dm", { orgId: org, userIds: [uid] }));
    denied(await command("dm", { orgId: org, userIds: Array.from({ length: 8 }, () => crypto.randomUUID()) }));
    const group = await command("dm", { orgId: org, userIds: [other, third] }); ok(group); expect((group.data as { kind: string }).kind).toBe("group_dm");
    const ticket = await command("upload", { channelId: pub, name: "fixture.txt", mime: "text/plain", size: 5 }); ok(ticket);
    const path = (ticket.data as { path: string }).path; objects.push(path);
    denied(await command("upload", { channelId: pub, name: "x.svg", mime: "image/svg+xml", size: 1 }));
    denied(await command("upload", { channelId: pub, name: "x.png", mime: "application/pdf", size: 1 }));
    denied(await command("upload", { channelId: pub, name: "x.pdf", mime: "application/pdf", size: 26214401 }));
    denied(await client.storage.from("workspace-files").upload(`${foreignOrg}/${foreignCh}/${crypto.randomUUID()}-x.txt`, new Blob(["hello"], { type: "text/plain" })));
    ok(await client.storage.from("workspace-files").upload(path, new Blob(["hello"], { type: "text/plain" })));
    ok(await command("attach", { messageId: first.id, path }));
    const signed = await client.storage.from("workspace-files").createSignedUrl(path, 600); ok(signed);
    const token = signed.data?.signedUrl.split("token=")[1]; if (!token) throw new Error("Signed URL missing");
    const claims = JSON.parse(Buffer.from(decodeURIComponent(token).split(".")[1] ?? "", "base64url").toString());
    expect(claims.exp - claims.iat).toBe(600);
    // A guest only reads joined channels in their one assigned client space.
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", uid));
    expect((await client.from("channels").select("id").eq("org_id", org)).data?.map(c => c.id).sort()).toEqual([pub].sort());
    denied(await command("create", { orgId: org, name: "guest-create", kind: "public" }));
    denied(await command("join", { channelId: privateId }));
    denied(await command("dm", { orgId: org, userIds: [third], spaceId: space }));
    ok(await command("dm", { orgId: org, userIds: [other], spaceId: space }));
    // Archived channels reject every write and heartbeat, but remain readable.
    ok(await admin.from("channels").update({ archived_at: new Date().toISOString() }).eq("id", pub));
    for (const [action, data] of [["send", { channelId: pub, body: "No" }], ["edit", { messageId: first.id, body: "No" }], ["delete", { messageId: first.id }], ["reaction", { messageId: first.id, emoji: ":heart:" }], ["upload", { channelId: pub, name: "a.txt", mime: "text/plain", size: 1 }]] as const) denied(await command(action, data));
    denied(await client.rpc("chat_heartbeat", { _channel: pub, _typing: true }));
    expect((await client.from("messages").select("id").eq("id", first.id)).data).toEqual([{ id: first.id }]);
    // Counter boundary uses unique fixture subjects and the real atomic limiter.
    for (const [name, limit, window] of [["messages", 20, 60], ["reactions", 60, 60], ["uploads", 30, 3600]] as const) {
      const subject = `chat-fixture:${org}:${name}:${crypto.randomUUID()}`;
      const at = new Date().toISOString();
      const consume = () => admin.rpc("consume_rate_limit_at", { _subject: subject, _action: name, _limit: limit, _window_seconds: window, _at: at });
      const results = await Promise.all(Array.from({ length: limit }, consume));
      for (const r of results) expect(r.data).toMatchObject({ allowed: true });
      expect((await consume()).data).toMatchObject({ allowed: false });
      ok(await admin.from("rate_limits").delete().eq("subject", subject));
    }
  } finally {
    ok(await admin.from("rate_limits").delete().like("subject", `chat-fixture:${org}:%`));
    if (objects.length) ok(await admin.storage.from("workspace-files").remove(objects));
    ok(await admin.from("orgs").delete().in("id", [org, foreignOrg]));
    expect((await admin.from("orgs").select("id").in("id", [org, foreignOrg])).data).toEqual([]);
  }
}, 120000);