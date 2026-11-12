import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { canArchiveClient, canCreateClient } from "../agency-clients";

// A1c live checks use only per-run fixture orgs, users, prospects and storage. No analysis/reveal functions run.
const sessionPath = `${homedir()}/.cache/lovable-auth/session.json`;
const session = process.env["LOVABLE_BROWSER_SUPABASE_SESSION_JSON"] || (existsSync(sessionPath) ? JSON.stringify(JSON.parse(readFileSync(sessionPath, "utf8")).session) : undefined);
type Db = SupabaseClient<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe.skipIf(!session)("agency A1c: Clients, logos, solo setup and scoped Rover (fixtures only)", () => {
  const s = session ? JSON.parse(session) as { access_token: string; user: { id: string } } : null;
  const url = process.env["SUPABASE_URL"]!, key = process.env["SUPABASE_PUBLISHABLE_KEY"]!, adminKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${s?.access_token}` } } }) as unknown as Db;
  const admin = createClient<Database>(url, adminKey, { auth: { persistSession: false } }) as unknown as Db;
  const uid = s?.user.id ?? "", tag = `a1cfixture${Date.now().toString(36)}`;
  const org = crypto.randomUUID(), A = crypto.randomUUID(), B = crypto.randomUUID();
  let other = "", otherPassword = "", solo = "", soloPassword = "", soloOrg = "", createdSpace = "";
  let otherClient: Db, soloClient: Db;
  const objects: string[] = [];
  const ok = (r: { error: unknown }) => expect(r.error).toBeNull();
  const setRole = async (role: string) => ok(await admin.from("members").update({ role }).eq("org_id", org).eq("user_id", uid));
  const ctx = () => ({ supabase: client, userId: uid });

  beforeAll(async () => {
    if (!s) return;
    otherPassword = crypto.randomUUID(); soloPassword = crypto.randomUUID();
    const [u1, u2] = await Promise.all([
      admin.auth.admin.createUser({ email: `${tag}-member@example.invalid`, email_confirm: true, password: otherPassword }),
      admin.auth.admin.createUser({ email: `${tag}-solo@example.invalid`, email_confirm: true, password: soloPassword }),
    ]);
    if (u1.error || !u1.data.user || u2.error || !u2.data.user) throw new Error("fixture users");
    other = u1.data.user.id; solo = u2.data.user.id;
    otherClient = createClient<Database>(url, key, { auth: { persistSession: false } }) as unknown as Db;
    soloClient = createClient<Database>(url, key, { auth: { persistSession: false } }) as unknown as Db;
    ok(await otherClient.auth.signInWithPassword({ email: `${tag}-member@example.invalid`, password: otherPassword }));
    ok(await soloClient.auth.signInWithPassword({ email: `${tag}-solo@example.invalid`, password: soloPassword }));
    ok(await admin.from("orgs").insert({ id: org, name: `${tag} agency`, created_by: uid }));
    ok(await admin.from("members").insert([
      { org_id: org, user_id: uid, email: "a1c@example.invalid", role: "owner" },
      { org_id: org, user_id: other, email: `${tag}-member@example.invalid`, role: "member" },
    ]));
    ok(await admin.from("spaces").insert([{ id: A, org_id: org, name: `${tag} A`, kind: "client" }, { id: B, org_id: org, name: `${tag} B`, kind: "client" }]));
    ok(await admin.from("space_members").insert({ org_id: org, space_id: A, user_id: uid }));
    ok(await admin.from("prospects").insert([
      { user_id: uid, org_id: org, space_id: A, business_name: `${tag} Alpha`, industry: "Dental", status: "contacted" },
      { user_id: uid, org_id: org, space_id: B, business_name: `${tag} Secret B`, industry: "Dental", status: "new" },
      { user_id: uid, org_id: null, space_id: null, business_name: `${tag} Personal`, industry: "Dental", status: "new" },
    ]));
    const a = (await admin.from("prospects").select("id").eq("space_id", A).like("business_name", `${tag}%`).single()).data!;
    const b = (await admin.from("prospects").select("id").eq("space_id", B).like("business_name", `${tag}%`).single()).data!;
    ok(await admin.from("deals").insert([{ user_id: uid, org_id: org, space_id: A, prospect_id: a.id, title: `${tag} open deal`, outcome: "open" }, { user_id: uid, org_id: org, space_id: B, prospect_id: b.id, title: `${tag} hidden deal`, outcome: "open" }]));
  }, 120_000);

  afterAll(async () => {
    if (!s) return;
    if (objects.length) await admin.storage.from("workspace-files").remove(objects);
    const orgs = [org, soloOrg].filter(Boolean);
    await admin.from("deals").delete().in("org_id", orgs);
    await admin.from("prospect_activities").delete().in("org_id", orgs);
    await admin.from("prospects").delete().like("business_name", `${tag}%`);
    await admin.from("rate_limits").delete().eq("subject", uid).in("action", ["write", "heavy_write"]);
    for (const id of orgs) await admin.from("orgs").delete().eq("id", id);
    if (other) await admin.auth.admin.deleteUser(other);
    if (solo) await admin.auth.admin.deleteUser(solo);
    expect((await admin.from("orgs").select("id").in("id", orgs)).data).toEqual([]);
  }, 120_000);

  it("create and settings permissions are manager+, archive/restore owner/admin, and archived is read-only", async () => {
    const { saveClientSettings, updateClientArchive, clientGuard } = await import("../agency-clients.functions");
    for (const role of ["owner", "admin", "manager", "member", "guest"] as const) {
      await setRole(role);
      let saved = true;
      try { await saveClientSettings(ctx(), { id: A, orgId: org, name: `${tag} renamed`, color: "#00398C", target: 8 }); } catch { saved = false; }
      expect({ role, saved, expected: canCreateClient(role) }).toEqual({ role, saved, expected: ["owner", "admin", "manager"].includes(role) });
      let archived = true;
      try { await updateClientArchive(ctx(), { orgId: org, spaceId: A, archived: true }); } catch { archived = false; }
      expect({ role, archived, expected: canArchiveClient(role) }).toEqual({ role, archived, expected: ["owner", "admin"].includes(role) });
      if (archived) {
        await expect(clientGuard(ctx(), org, A, "read")).resolves.toMatchObject({ role });
        await expect(clientGuard(ctx(), org, A, "edit")).rejects.toThrow(/access/);
        await updateClientArchive(ctx(), { orgId: org, spaceId: A, archived: false });
      }
    }
    await setRole("manager");
    const made = await saveClientSettings(ctx(), { orgId: org, name: `${tag} created`, color: "#102d65", target: 4 });
    createdSpace = made.id;
    const row = (await admin.from("spaces").select("kind,brand_color,target_meetings_per_month").eq("id", createdSpace).single()).data;
    expect(row).toMatchObject({ kind: "client", brand_color: "#102d65", target_meetings_per_month: 4 });
    await setRole("owner");
  });

  it("staff assignment changes access immediately and guests cannot be assigned", async () => {
    await setRole("manager");
    const { updateClientStaff } = await import("../agency-clients.functions");
    await updateClientStaff(ctx(), { orgId: org, spaceId: A, add: [other], remove: [] });
    expect((await otherClient.from("prospects").select("id,business_name").like("business_name", `${tag}%`)).data?.map((p: { business_name: string }) => p.business_name)).toEqual([`${tag} Alpha`]);
    await updateClientStaff(ctx(), { orgId: org, spaceId: A, add: [], remove: [other] });
    expect((await otherClient.from("prospects").select("id").like("business_name", `${tag}%`)).data).toEqual([]);
    ok(await admin.from("members").update({ role: "guest" }).eq("org_id", org).eq("user_id", other));
    await expect(updateClientStaff(ctx(), { orgId: org, spaceId: A, add: [other], remove: [] })).rejects.toThrow(/non-guest/);
    ok(await admin.from("members").update({ role: "member" }).eq("org_id", org).eq("user_id", other));
    await setRole("owner");
  });

  it("logo upload validation checks real bytes and stores only the org's client path", async () => {
    const { verifyLogo } = await import("../agency-clients.functions");
    const good = `org/${org}/client-logos/${A}/${crypto.randomUUID()}.png`;
    const bad = `org/${org}/client-logos/${A}/${crypto.randomUUID()}.png`;
    objects.push(good, bad);
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    ok(await admin.storage.from("workspace-files").upload(good, new Blob([bytes], { type: "image/png" }), { contentType: "image/png" }));
    await expect(verifyLogo(good, org, A)).resolves.toBe(good);
    ok(await admin.storage.from("workspace-files").upload(bad, new Blob(["<svg onload=alert(1)>"], { type: "image/png" }), { contentType: "image/png" }));
    await expect(verifyLogo(bad, org, A)).rejects.toThrow(/bytes/);
    await expect(verifyLogo(`org/${org}/agency-logo/${crypto.randomUUID()}.png`, org, A)).rejects.toThrow(/path/);
  });

  it("move cap and role checks stay enforced by the existing move RPC", async () => {
    await setRole("member");
    const mine = (await admin.from("prospects").select("id").is("org_id", null).like("business_name", `${tag}%`).single()).data!;
    expect((await client.rpc("rover_move_to_client", { _ids: [mine.id], _org: org, _space: A })).error?.message).toMatch(/manager/);
    expect((await client.rpc("rover_move_to_client", { _ids: Array.from({ length: 501 }, () => crypto.randomUUID()), _org: org, _space: A })).error?.message).toMatch(/500/);
    expect((await admin.from("prospects").select("org_id").eq("id", mine.id).single()).data?.org_id).toBeNull();
    await setRole("owner");
  });

  it("solo user creates an agency and first client exactly once", async () => {
    const { createSoloAgency } = await import("../agency-clients.functions");
    const made = await createSoloAgency({ supabase: soloClient, userId: solo }, { agencyName: `${tag} solo agency`, clientName: `${tag} first client`, color: "#00398C", target: 6 });
    soloOrg = made.orgId;
    const member = (await admin.from("members").select("role").eq("org_id", soloOrg).eq("user_id", solo).single()).data;
    const space = (await admin.from("spaces").select("kind,target_meetings_per_month").eq("id", made.spaceId).single()).data;
    expect(member?.role).toBe("owner");
    expect(space).toMatchObject({ kind: "client", target_meetings_per_month: 6 });
    await expect(createSoloAgency({ supabase: soloClient, userId: solo }, { agencyName: "Again", clientName: "Again" })).rejects.toThrow(/already/);
  });

  it("@Rover client context includes only the current client and refuses guests", async () => {
    await setRole("member");
    const { loadClientRoverContext } = await import("../agency-rover.server");
    const context = await loadClientRoverContext(client as never, uid, org, A, tag);
    expect(context.prompt).toContain(`${tag} Alpha`);
    expect(context.prompt).toContain(`${tag} open deal`);
    expect(context.prompt).not.toContain("Secret B");
    expect(context.prompt).not.toContain("hidden deal");
    expect(context.prompt).not.toContain("Personal");
    expect(context.ids.every(id => /^(prospect|deal):/.test(id))).toBe(true);
    await setRole("guest");
    await expect(loadClientRoverContext(client as never, uid, org, A, tag)).rejects.toThrow(/access/);
    await setRole("owner");
  });
});
