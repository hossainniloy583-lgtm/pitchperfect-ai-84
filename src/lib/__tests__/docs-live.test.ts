import { it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const docOf = (...content: unknown[]) => ({ type: "doc", content }) as unknown as NonNullable<Json>;

it.skipIf(!session)("live docs: roles, guest visibility and versions, allowlist, images, links, versions, rate limit, isolation, backfill", async () => {
  if (!session) throw new Error("Session required");
  const s = JSON.parse(session) as { access_token: string; user: { id: string } };
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"], adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key || !adminKey) throw new Error("Configuration missing");
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } });
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } });
  const uid = s.user.id, other = crypto.randomUUID(), org = crypto.randomUUID(), foreign = crypto.randomUUID(), space = crypto.randomUUID(), foreignSpace = crypto.randomUUID();
  const objects: string[] = [];
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const deny = (r: { error: unknown }, pattern?: RegExp) => { expect(r.error).toBeTruthy(); if (pattern) expect((r.error as { message: string }).message).toMatch(pattern); };
  const cmd = (action: string, data: Record<string, unknown>) => client.rpc("doc_command", { _action: action, _data: data as Json });
  const idOf = (r: { data: unknown }) => (r.data as { id: string }).id;
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const resetLimits = async () => ok(await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["doc_save", "doc_write", "doc_upload"]));
  try {
    await resetLimits();
    ok(await admin.from("orgs").insert([{ id: org, name: "docs-3a-fixture", created_by: uid }, { id: foreign, name: "docs-3a-foreign-fixture", created_by: other }]));
    ok(await admin.from("members").insert([{ org_id: org, user_id: uid, email: "docs@example.invalid", role: "member" }, { org_id: org, user_id: other, email: "other@example.invalid", role: "member" }, { org_id: foreign, user_id: other, email: "other@example.invalid", role: "owner" }]));
    ok(await admin.from("spaces").insert([{ id: space, org_id: org, name: "Docs", kind: "client" }, { id: foreignSpace, org_id: foreign, name: "Foreign", kind: "client" }]));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: space, user_id: uid }));
    const foreignDoc = (await admin.from("space_docs").insert({ org_id: foreign, space_id: foreignSpace, title: "Foreign page", created_by: other }).select("id").single()).data;
    if (!foreignDoc) throw new Error("Foreign fixture missing");
    const base = { orgId: org, spaceId: space };

    // Write, archive and visibility permissions by role.
    for (const role of ["member", "manager", "admin", "owner"] as const) {
      await setRole(role);
      const created = await cmd("create", { ...base, title: `Page ${role}` }); ok(created);
      const id = idOf(created);
      ok(await cmd("save", { docId: id, title: `Edited ${role}`, bodyJson: docOf(paragraph("Hello")) }));
      expect((await client.from("space_docs").select("title,body_text").eq("id", id).single()).data).toEqual({ title: `Edited ${role}`, body_text: "Hello" });
      deny(await client.from("space_docs").update({ title: "forged" }).eq("id", id).select());
      const visibility = await cmd("visibility", { docId: id, clientVisible: true });
      const archive = await cmd("archive", { docId: id });
      const sharedCreate = await cmd("create", { ...base, title: "Shared", clientVisible: true });
      const template = await cmd("template_save", { orgId: org, name: `T ${role}`, bodyJson: docOf(paragraph("Template")) });
      if (role === "member") { deny(visibility, /Manager/); deny(archive, /Manager/); deny(sharedCreate, /Manager/); deny(template, /Manager/); }
      else {
        ok(visibility); ok(archive); ok(sharedCreate); ok(template);
        deny(await cmd("save", { docId: id, title: "After archive" }), /read-only/);
        ok(await cmd("archive", { docId: idOf(sharedCreate) }));
      }
      await resetLimits();
    }
    deny(await cmd("template_save", { orgId: org, templateId: "00000000-0000-4000-8000-00000000d001", name: "Changed", bodyJson: docOf() }), /Built-in/);
    deny(await cmd("template_save", { orgId: org, name: "With mention", bodyJson: docOf({ type: "paragraph", content: [{ type: "mention", attrs: { id: uid, label: "me" } }] }) }), /templates/);

    // Template-based creation (owner from here on).
    const fromTemplate = await cmd("create", { ...base, templateId: "00000000-0000-4000-8000-00000000d001" }); ok(fromTemplate);
    const meeting = (await client.from("space_docs").select("title,body_text").eq("id", idOf(fromTemplate)).single()).data;
    expect(meeting?.title).toBe("Meeting notes");
    expect(meeting?.body_text).toContain("Action items");

    // Allowlist: script, iframe, unknown nodes, unknown attrs and unsafe links are refused by the database.
    const page = idOf(await cmd("create", { ...base, title: "Allowlist" }));
    const rejects: [string, unknown][] = [
      ["script", docOf({ type: "script", content: [{ type: "text", text: "alert(1)" }] })],
      ["iframe", docOf({ type: "iframe", attrs: { src: "https://evil.example" } })],
      ["unknown", docOf({ type: "fancyWidget" })],
      ["style attr", docOf({ type: "paragraph", attrs: { style: "color:red" } })],
      ["heading 4", docOf({ type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "H4" }] })],
      ["javascript link", docOf({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] })],
      ["mixed-case javascript", docOf({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: " JaVaScRiPt:alert(1)" } }] }] })],
      ["data link", docOf({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "data:text/html,<b>" } }] }] })],
      ["unknown mark", docOf({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "highlight" }] }] })],
      ["root not doc", { type: "paragraph" }],
    ];
    for (const [label, bodyJson] of rejects) { const r = await cmd("save", { docId: page, bodyJson }); expect(r.error, label).toBeTruthy(); }
    ok(await cmd("save", { docId: page, bodyJson: docOf({ type: "paragraph", content: [{ type: "text", text: "safe", marks: [{ type: "link", attrs: { href: "https://example.com", target: "_blank", rel: "noopener noreferrer nofollow", class: null } }, { type: "bold" }] }] }) }));
    await resetLimits();

    // Images: other-org or unregistered paths are refused; an uploaded same-org image is accepted and readable via a signed URL.
    const fake = crypto.randomUUID();
    deny(await cmd("save", { docId: page, bodyJson: docOf({ type: "image", attrs: { src: `${foreign}/docs/${foreignDoc.id}/${fake}-x.png` } }) }), /organization/);
    deny(await cmd("save", { docId: page, bodyJson: docOf({ type: "image", attrs: { src: `${org}/docs/${page}/${fake}-x.png` } }) }), /organization/);
    deny(await cmd("upload", { docId: page, name: "x.svg", mime: "image/svg+xml", size: 10 }));
    const ticket = await cmd("upload", { docId: page, name: "pixel.png", mime: "image/png", size: 68 }); ok(ticket);
    const path = (ticket.data as { path: string }).path; objects.push(path);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
    expect(png.length).toBe(68);
    ok(await client.storage.from("workspace-files").upload(path, new Blob([png], { type: "image/png" }), { contentType: "image/png" }));
    ok(await cmd("attach", { docId: page, path }));
    ok(await cmd("save", { docId: page, bodyJson: docOf({ type: "image", attrs: { src: path, alt: "pixel", title: null, width: null, height: null } }) }));
    const signed = await client.storage.from("workspace-files").createSignedUrl(path, 600); ok(signed);
    expect((await fetch(signed.data!.signedUrl)).status).toBe(200);
    await resetLimits();

    // Links and mentions: tasks in this org, pages the caller can read, people with space access only.
    const list = (await admin.from("task_lists").select("id").eq("space_id", space).single()).data;
    const todo = (await admin.from("task_statuses").select("id").eq("space_id", space).eq("category", "todo").single()).data;
    if (!list || !todo) throw new Error("Task defaults missing");
    const task = await client.rpc("work_command", { _action: "task_create", _data: { ...base, listId: list.id, statusId: todo.id, title: "Linked task" } }); ok(task);
    const taskId = idOf(task);
    ok(await cmd("save", { docId: page, bodyJson: docOf({ type: "paragraph", content: [{ type: "taskLink", attrs: { id: taskId, label: "Linked task", mentionSuggestionChar: "#" } }, { type: "mention", attrs: { id: uid, label: "Me", mentionSuggestionChar: "@" } }, { type: "docLink", attrs: { id: idOf(fromTemplate), label: "Meeting notes", mentionSuggestionChar: "[[" } }] }) }));
    expect((await client.from("doc_links").select("task_id,target_doc_id").eq("doc_id", page)).data?.length).toBe(2);
    deny(await cmd("save", { docId: page, bodyJson: docOf({ type: "paragraph", content: [{ type: "mention", attrs: { id: other, label: "No space access" } }] }) }), /space access/);
    deny(await cmd("save", { docId: page, bodyJson: docOf({ type: "paragraph", content: [{ type: "docLink", attrs: { id: foreignDoc.id, label: "Foreign" } }] }) }), /accessible/);
    await resetLimits();

    // Nesting: at most three levels; no foreign parents.
    const l1 = idOf(await cmd("create", { ...base, title: "L1" }));
    const l2 = idOf(await cmd("create", { ...base, title: "L2", parentId: l1 }));
    const l3 = await cmd("create", { ...base, title: "L3", parentId: l2 }); ok(l3);
    deny(await cmd("create", { ...base, title: "L4", parentId: idOf(l3) }), /3 levels/);
    deny(await cmd("move", { docId: l1, parentId: idOf(l3), position: 0 }));
    deny(await cmd("create", { ...base, title: "Foreign child", parentId: foreignDoc.id }));
    await resetLimits();

    // Versions: one per 2 minutes (newest refreshed), forced on create/restore, capped at 50.
    const v = idOf(await cmd("create", { ...base, title: "Versions", bodyJson: docOf(paragraph("one")) }));
    ok(await cmd("save", { docId: v, bodyJson: docOf(paragraph("two")) }));
    ok(await cmd("save", { docId: v, bodyJson: docOf(paragraph("three")) }));
    let versions = (await client.from("doc_versions").select("version,body_json").eq("doc_id", v).order("version")).data ?? [];
    expect(versions.map(x => x.version)).toEqual([1]);
    expect(JSON.stringify(versions[0]?.body_json)).toContain("three");
    ok(await admin.from("doc_versions").update({ created_at: new Date(Date.now() - 180_000).toISOString() }).eq("doc_id", v));
    ok(await cmd("save", { docId: v, bodyJson: docOf(paragraph("four")) }));
    versions = (await client.from("doc_versions").select("version,body_json").eq("doc_id", v).order("version")).data ?? [];
    expect(versions.map(x => x.version)).toEqual([1, 2]);
    const restore = await cmd("restore_version", { versionId: (await client.from("doc_versions").select("id").eq("doc_id", v).eq("version", 1).single()).data!.id }); ok(restore);
    expect((await client.from("space_docs").select("body_text").eq("id", v).single()).data?.body_text).toBe("three");
    const old = new Date(Date.now() - 600_000).toISOString();
    ok(await admin.from("doc_versions").insert(Array.from({ length: 50 }, (_, i) => ({ doc_id: v, org_id: org, version: 4 + i, title: "Old", body_json: docOf(paragraph(`old ${i}`)), author_id: uid, created_at: old }))));
    ok(await admin.from("doc_versions").update({ created_at: old }).eq("doc_id", v));
    ok(await cmd("save", { docId: v, bodyJson: docOf(paragraph("five")) }));
    const capped = (await client.from("doc_versions").select("version").eq("doc_id", v).order("version")).data ?? [];
    expect(capped.length).toBe(50);
    expect(capped[0]?.version).toBe(5);
    expect(capped.at(-1)?.version).toBe(54);
    await resetLimits();

    // Guest visibility: only shared pages whose ancestors are shared, and only versions snapshotted while shared.
    const shared = idOf(await cmd("create", { ...base, title: "Shared page", bodyJson: docOf(paragraph("internal draft")) }));
    ok(await cmd("save", { docId: shared, bodyJson: docOf(paragraph("still internal")) }));
    ok(await cmd("visibility", { docId: shared, clientVisible: true }));
    const sharedChild = idOf(await cmd("create", { ...base, title: "Shared child", parentId: shared, clientVisible: true }));
    const hiddenParent = idOf(await cmd("create", { ...base, title: "Hidden parent" }));
    const orphan = idOf(await cmd("create", { ...base, title: "Visible under hidden", parentId: hiddenParent, clientVisible: true }));
    await setRole("guest");
    const guestDocs = (await client.from("space_docs").select("id").eq("org_id", org).is("archived_at", null)).data?.map(r => r.id).sort();
    expect(guestDocs).toEqual([shared, sharedChild].sort());
    expect((await client.from("space_docs").select("id").in("id", [hiddenParent, orphan, page]).then(r => r.data))).toEqual([]);
    const guestVersions = (await client.from("doc_versions").select("version,body_json").eq("doc_id", shared)).data ?? [];
    expect(guestVersions.length).toBe(1);
    expect(JSON.stringify(guestVersions)).not.toContain("internal draft");
    expect((await client.from("doc_versions").select("id").eq("doc_id", page)).data).toEqual([]);
    expect((await client.from("doc_activity").select("id").eq("doc_id", page)).data).toEqual([]);
    deny(await cmd("save", { docId: shared, title: "Guest edit" }), /Guests/);
    deny(await cmd("create", { ...base, title: "Guest page" }), /Guests/);
    expect((await client.from("doc_templates").select("id").eq("org_id", org)).data).toEqual([]);
    const guestSigned = await client.storage.from("workspace-files").createSignedUrl(path, 600);
    expect(guestSigned.error).toBeTruthy();
    await setRole("owner");

    // Cross-org isolation.
    expect((await client.from("space_docs").select("id").eq("org_id", foreign)).data).toEqual([]);
    deny(await cmd("save", { docId: foreignDoc.id, title: "Cross org" }), /access denied/);
    deny(await cmd("create", { orgId: foreign, spaceId: foreignSpace, title: "Cross org" }), /access denied/);

    // Body-free audit: activity rows hold only ids, kind and time.
    const activity = (await client.from("doc_activity").select("*").eq("doc_id", page).limit(1)).data?.[0];
    expect(Object.keys(activity ?? {}).sort()).toEqual(["actor_id", "created_at", "doc_id", "id", "kind", "org_id"]);

    // Migration idempotency: the legacy backfill converts once and never duplicates versions.
    const legacy = (await admin.from("space_docs").insert({ org_id: org, space_id: space, title: "Legacy", body: "Line one\n\nLine three", created_by: uid }).select("id").single()).data!;
    const first = await admin.rpc("doc_backfill_legacy"); ok(first);
    expect(first.data).toBeGreaterThanOrEqual(1);
    const second = await admin.rpc("doc_backfill_legacy"); ok(second);
    expect(second.data).toBe(0);
    const converted = (await admin.from("space_docs").select("body_json,body_text").eq("id", legacy.id).single()).data;
    expect((converted?.body_json as { content: unknown[] }).content).toHaveLength(3);
    expect(converted?.body_text).toBe("Line one Line three");
    expect((await admin.from("doc_versions").select("id").eq("doc_id", legacy.id)).data).toHaveLength(1);

    // Rate limit: 30 saves per user per minute, enforced in the database.
    await resetLimits();
    while (new Date().getSeconds() > 40) await new Promise(r => setTimeout(r, 1000));
    const results: boolean[] = [];
    for (let i = 0; i < 31; i++) results.push(!(await cmd("save", { docId: v, title: `Save ${i}` })).error);
    expect(results.slice(0, 30).every(Boolean)).toBe(true);
    expect(results[30]).toBe(false);
  } finally {
    if (objects.length) ok(await admin.storage.from("workspace-files").remove(objects));
    const fixtureTasks = (await admin.from("tasks").select("id").in("org_id", [org, foreign])).data ?? [];
    if (fixtureTasks.length) ok(await admin.from("task_assignees").delete().in("task_id", fixtureTasks.map(t => t.id)));
    ok(await admin.from("orgs").delete().in("id", [org, foreign]));
    expect((await admin.from("orgs").select("id").in("id", [org, foreign])).data).toEqual([]);
    await resetLimits();
  }
}, 240000);
