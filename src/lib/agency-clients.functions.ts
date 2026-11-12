import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { scopeInput } from "./rover-scope";
import { canArchiveClient, canCreateClient, canEditAgencyBranding, cleanMoveSelection, detectImageType, resolveReportBranding, validLogoPath, validateLogoMeta } from "./agency-clients";

const uuid = z.string().uuid();
const color = z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional();
const logoMeta = z.object({ orgId: uuid, spaceId: uuid.optional(), name: z.string().max(200), type: z.string().max(80), size: z.number().int() });
const clientFields = z.object({ id: uuid.optional(), orgId: uuid, spaceId: uuid.optional(), name: z.string().trim().min(1).max(120), color, target: z.number().int().min(0).max(10000).nullable().optional(), logoPath: z.string().max(300).nullable().optional() });

type Ctx = { supabase: SupabaseClient<Database>; userId: string };
async function feature(context: Ctx) {
  const { requireFeature } = await import("./entitlements.server");
  await requireFeature(context.supabase, context.userId, "agency_workflow");
}
async function limited(context: Ctx, heavy = false) {
  const { enforceRateLimit } = await import("./rate-limit.server");
  await enforceRateLimit(context.userId, heavy ? "heavy_write" : "write", undefined, true);
}
async function adminDb() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
async function orgRole(context: Ctx, orgId: string) {
  const { data } = await context.supabase.from("members").select("role").eq("org_id", orgId).eq("user_id", context.userId).maybeSingle();
  if (!data?.role || data.role === "guest") throw new Error("You don't have access to this agency.");
  return data.role as string;
}
export async function orgGuard(context: Ctx, orgId: string, roles: string[]) {
  const role = await orgRole(context, orgId);
  if (!roles.includes(role)) throw new Error("Your agency role can't do that.");
  return role;
}
export async function clientGuard(context: Ctx, orgId: string, spaceId: string, action: "read" | "edit" | "move" = "edit", allowArchived = false) {
  if (allowArchived) {
    const role = await orgRole(context, orgId);
    const { data: access } = await context.supabase.rpc("rover_scope_readable", { _org: orgId, _space: spaceId });
    if (!access) throw new Error("You don't have access to this client.");
    const { data: space } = await context.supabase.from("spaces").select("kind").eq("id", spaceId).eq("org_id", orgId).maybeSingle();
    if (space?.kind !== "client") throw new Error("Choose a client account.");
    return { role, scope: { kind: "client" as const, orgId, spaceId } };
  }
  const { resolveScope } = await import("./rover-scope.server");
  const r = await resolveScope(context, { orgId, spaceId }, action);
  const { data: space } = await r.read.from("spaces").select("kind").eq("id", spaceId).eq("org_id", orgId).maybeSingle();
  if (space?.kind !== "client") throw new Error("Choose a client account.");
  return { role: r.role!, scope: r.scope };
}
async function sign(path: string | null | undefined) {
  if (!path) return null;
  const db = await adminDb();
  const { data } = await db.storage.from("workspace-files").createSignedUrl(path, 3600);
  if (!data?.signedUrl) return null;
  // Signed URLs are rendered by the browser, so use its configured storage origin (the server-only origin can be
  // sandbox-local in development). Preserve any proxy base path and the signed path/query exactly.
  const browserBase = process.env["VITE_SUPABASE_URL"];
  if (!browserBase) return data.signedUrl;
  const base = new URL(browserBase), signedUrl = new URL(data.signedUrl);
  signedUrl.protocol = base.protocol;
  signedUrl.host = base.host;
  signedUrl.pathname = `${base.pathname.replace(/\/$/, "")}${signedUrl.pathname}`.replace(/\/{2,}/g, "/");
  return signedUrl.toString();
}
export async function verifyLogo(path: string, orgId: string, spaceId?: string) {
  if (!validLogoPath(path, orgId, spaceId)) throw new Error("Invalid logo path.");
  const db = await adminDb();
  const { data: blob, error } = await db.storage.from("workspace-files").download(path);
  if (error || !blob || blob.size > 2 * 1024 * 1024) throw new Error("The logo upload is unavailable or too large.");
  const type = detectImageType(new Uint8Array(await blob.arrayBuffer()));
  if (!type || !path.toLowerCase().endsWith(type === "image/jpeg" ? ".jpg" : type === "image/png" ? ".png" : ".webp")) {
    // JPEG uploads may use .jpeg as well as .jpg.
    if (!(type === "image/jpeg" && path.toLowerCase().endsWith(".jpeg"))) {
      await db.storage.from("workspace-files").remove([path]);
      throw new Error("The logo bytes do not match a PNG, JPEG or WebP image.");
    }
  }
  return path;
}
export async function createClientRow(context: Ctx, input: { orgId: string; name: string; color?: string | null | undefined; target?: number | null | undefined }) {
  const db = await adminDb();
  const { data: space, error } = await db.from("spaces").insert({ org_id: input.orgId, name: input.name, kind: "client", brand_color: input.color ?? null, target_meetings_per_month: input.target ?? null }).select("id").single();
  if (error || !space) throw new Error("Could not create this client.");
  const { error: memberError } = await db.from("space_members").insert({ org_id: input.orgId, space_id: space.id, user_id: context.userId });
  if (memberError) { await db.from("spaces").delete().eq("id", space.id); throw new Error("Could not assign you to this client."); }
  const { error: initError } = await db.rpc("work_init_space", { _space: space.id });
  if (initError) { await db.from("spaces").delete().eq("id", space.id); throw new Error("Could not initialize the client's task board."); }
  await db.from("space_activity").insert({ org_id: input.orgId, space_id: space.id, actor_id: context.userId, detail: "Client account created" });
  return space.id as string;
}

export type ClientCard = {
  id: string; orgId: string; name: string; color: string | null; logoUrl: string | null; archivedAt: string | null;
  target: number | null; prospects: number; openDeals: number; meetings: number; lastActivity: string | null;
  staff: { id: string; name: string; avatarUrl: string | null }[];
};

export const listClients = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await feature(context as Ctx);
  return loadClients(context as Ctx);
});

/** Read the same caller-RLS data for the page and its membership regression test. */
export async function loadClients(context: Ctx) {
  const db = context.supabase;
  const [memberships, personal, legacy] = await Promise.all([
    db.from("members").select("org_id,role,orgs!members_org_id_fkey(name,brand_color,brand_logo_path)").eq("user_id", context.userId).neq("role", "guest").limit(20),
    db.from("prospects").select("id,business_name,website,city,country,created_at").eq("user_id", context.userId).is("org_id", null).order("business_name").limit(1000),
    db.from("client_workspaces").select("id,name,color,moved_at,moved_org_id,moved_space_id").eq("user_id", context.userId).order("name").limit(200),
  ]);
  if (memberships.error) throw new Error("Agency membership is unavailable. Please try again.");
  const orgs = (memberships.data ?? []) as unknown as { org_id: string; role: string; orgs: { name: string; brand_color: string | null; brand_logo_path: string | null } | null }[];
  if (!orgs.length) return { orgs: [], personalProspects: personal.data ?? [], legacyWorkspaces: legacy.data ?? [] };
  const orgIds = orgs.map(o => o.org_id);
  const month = new Date(); month.setUTCDate(1); month.setUTCHours(0, 0, 0, 0);
  const [spaces, prospects, deals, activities, spaceMembers] = await Promise.all([
    db.from("spaces").select("id,org_id,name,brand_color,brand_logo_path,target_meetings_per_month,archived_at").in("org_id", orgIds).eq("kind", "client").order("name").limit(500),
    db.from("prospects").select("id,org_id,space_id,updated_at").in("org_id", orgIds).limit(10000),
    db.from("deals").select("id,org_id,space_id,outcome,updated_at").in("org_id", orgIds).limit(10000),
    db.from("prospect_activities").select("id,org_id,space_id,kind,created_at").in("org_id", orgIds).order("created_at", { ascending: false }).limit(10000),
    db.from("space_members").select("org_id,space_id,user_id").in("org_id", orgIds).limit(10000),
  ]);
  const result = [];
  for (const org of orgs) {
    const ownSpaces = (spaces.data ?? []).filter(s => s.org_id === org.org_id);
    const { loadPeople } = await import("./people.server");
    const people = await loadPeople(db, org.org_id, context.userId);
    const clients: ClientCard[] = [];
    for (const space of ownSpaces) {
      try { await clientGuard(context as Ctx, org.org_id, space.id, "read"); } catch { continue; }
      const ps = (prospects.data ?? []).filter(p => p.space_id === space.id);
      const ds = (deals.data ?? []).filter(d => d.space_id === space.id);
      const acts = (activities.data ?? []).filter(a => a.space_id === space.id);
      const staff = (spaceMembers.data ?? []).filter(m => m.space_id === space.id).map(m => people.find(p => p.id === m.user_id)).filter(Boolean).slice(0, 8).map(p => ({ id: p!.id, name: p!.name, avatarUrl: p!.avatarUrl }));
      const dates = [...ps.map(p => p.updated_at), ...ds.map(d => d.updated_at), ...acts.map(a => a.created_at)].filter(Boolean).sort().reverse();
      clients.push({ id: space.id, orgId: org.org_id, name: space.name, color: space.brand_color, logoUrl: await sign(space.brand_logo_path), archivedAt: space.archived_at, target: space.target_meetings_per_month, prospects: ps.length, openDeals: ds.filter(d => d.outcome === "open").length, meetings: acts.filter(a => a.kind === "meeting" && a.created_at >= month.toISOString()).length, lastActivity: dates[0] ?? null, staff });
    }
    result.push({ id: org.org_id, name: org.orgs?.name ?? "Agency", role: org.role, color: org.orgs?.brand_color ?? null, logoUrl: await sign(org.orgs?.brand_logo_path), staff: people.filter(p => !p.is_guest).map(p => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl, role: p.role })), clients });
  }
  return { orgs: result, personalProspects: personal.data ?? [], legacyWorkspaces: legacy.data ?? [] };
}

export const getLogoUpload = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof logoMeta>) => logoMeta.parse(input))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx); await limited(context as Ctx);
    const invalid = validateLogoMeta(data);
    if (invalid) throw new Error(invalid);
    if (data.spaceId) {
      const g = await clientGuard(context as Ctx, data.orgId, data.spaceId, "edit");
      if (!canCreateClient(g.role)) throw new Error("Managers and above can change client logos.");
    } else await orgGuard(context as Ctx, data.orgId, ["owner", "admin"]);
    const ext = data.name.split(".").pop()!.toLowerCase();
    const path = data.spaceId ? `org/${data.orgId}/client-logos/${data.spaceId}/${crypto.randomUUID()}.${ext}` : `org/${data.orgId}/agency-logo/${crypto.randomUUID()}.${ext}`;
    const db = await adminDb();
    const { data: upload, error } = await db.storage.from("workspace-files").createSignedUploadUrl(path);
    if (error || !upload) throw new Error("Could not start the logo upload.");
    return { path, token: upload.token };
  });

export async function saveClientSettings(context: Ctx, data: z.infer<typeof clientFields>) {
    const id = data.id ?? data.spaceId;
    if (id) {
      const g = await clientGuard(context as Ctx, data.orgId, id, "edit");
      if (!canCreateClient(g.role)) throw new Error("Managers and above can change client settings.");
    } else await orgGuard(context as Ctx, data.orgId, ["owner", "admin", "manager"]);
    if (!id && data.logoPath) throw new Error("Create the client before uploading its logo.");
    const logoPath = data.logoPath ? await verifyLogo(data.logoPath, data.orgId, id) : data.logoPath === null ? null : undefined;
    const db = await adminDb();
    if (!id) {
      const spaceId = await createClientRow(context as Ctx, data);
      if (logoPath) await db.from("spaces").update({ brand_logo_path: logoPath }).eq("id", spaceId).eq("org_id", data.orgId);
      return { id: spaceId, orgId: data.orgId };
    }
    const patch: Record<string, unknown> = { name: data.name, brand_color: data.color ?? null, target_meetings_per_month: data.target ?? null };
    if (logoPath !== undefined) patch["brand_logo_path"] = logoPath;
    const { error } = await db.from("spaces").update(patch as never).eq("id", id).eq("org_id", data.orgId).eq("kind", "client");
    if (error) throw new Error("Could not save this client.");
    await db.from("space_activity").insert({ org_id: data.orgId, space_id: id, actor_id: context.userId, detail: "Client settings updated" });
    return { id, orgId: data.orgId };
}

export const saveClient = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof clientFields>) => clientFields.parse(input))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx); await limited(context as Ctx);
    return saveClientSettings(context as Ctx, data);
  });

export async function updateClientArchive(context: Ctx, data: { orgId: string; spaceId: string; archived: boolean }) {
    const g = await clientGuard(context as Ctx, data.orgId, data.spaceId, "read", true);
    if (!canArchiveClient(g.role)) throw new Error("Only owners and admins can archive or restore clients.");
    const db = await adminDb();
    const { error } = await db.from("spaces").update({ archived_at: data.archived ? new Date().toISOString() : null }).eq("id", data.spaceId).eq("org_id", data.orgId).eq("kind", "client");
    if (error) throw new Error("Could not update this client.");
    await db.from("space_activity").insert({ org_id: data.orgId, space_id: data.spaceId, actor_id: context.userId, detail: data.archived ? "Client archived" : "Client restored" });
    return { ok: true };
}

export const setClientArchived = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, spaceId: uuid, archived: z.boolean() }).parse(i))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx); await limited(context as Ctx);
    return updateClientArchive(context as Ctx, data);
  });

export async function updateClientStaff(context: Ctx, data: { orgId: string; spaceId: string; add: string[]; remove: string[] }) {
    const g = await clientGuard(context as Ctx, data.orgId, data.spaceId, "edit");
    if (!canCreateClient(g.role)) throw new Error("Managers and above can assign staff.");
    const ids = [...new Set([...data.add, ...data.remove])];
    const { data: members } = await context.supabase.from("members").select("user_id,role").eq("org_id", data.orgId).in("user_id", ids.length ? ids : [crypto.randomUUID()]);
    if ((members ?? []).length !== ids.length || (members ?? []).some((m: { role: string }) => m.role === "guest")) throw new Error("Staff must already be non-guest members of this agency.");
    const db = await adminDb();
    if (data.remove.length) await db.from("space_members").delete().eq("org_id", data.orgId).eq("space_id", data.spaceId).in("user_id", data.remove);
    if (data.add.length) {
      const { error } = await db.from("space_members").upsert(data.add.map(user_id => ({ org_id: data.orgId, space_id: data.spaceId, user_id })));
      if (error) throw new Error("Could not assign staff.");
    }
    await db.from("space_activity").insert({ org_id: data.orgId, space_id: data.spaceId, actor_id: context.userId, detail: `Client staff updated: ${data.add.length} added, ${data.remove.length} removed` });
    return { ok: true };
}

export const assignClientStaff = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, spaceId: uuid, add: z.array(uuid).max(200).default([]), remove: z.array(uuid).max(200).default([]) }).parse(i))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx); await limited(context as Ctx);
    return updateClientStaff(context as Ctx, data);
  });

export const saveAgencyBranding = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, name: z.string().trim().min(1).max(120), color, logoPath: z.string().max(300).nullable().optional() }).parse(i))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx); await limited(context as Ctx);
    const role = await orgRole(context as Ctx, data.orgId);
    if (!canEditAgencyBranding(role)) throw new Error("Only owners and admins can change agency branding.");
    const logoPath = data.logoPath ? await verifyLogo(data.logoPath, data.orgId) : data.logoPath === null ? null : undefined;
    const patch: Record<string, unknown> = { name: data.name, brand_color: data.color ?? null };
    if (logoPath !== undefined) patch["brand_logo_path"] = logoPath;
    const db = await adminDb();
    const { error } = await db.from("orgs").update(patch as never).eq("id", data.orgId);
    if (error) throw new Error("Could not save agency branding.");
    return { ok: true };
  });

export async function createSoloAgency(context: Ctx, data: { agencyName: string; clientName: string; color?: string | null | undefined; target?: number | null | undefined }) {
    const { data: existing } = await context.supabase.from("members").select("org_id").eq("user_id", context.userId).neq("role", "guest").limit(1);
    if (existing?.length) throw new Error("You already have an agency workspace.");
    const { data: orgId, error } = await context.supabase.rpc("create_workspace_org", { _name: data.agencyName });
    if (error || !orgId) throw new Error("Could not create your agency workspace.");
    try {
      await context.supabase.rpc("rover_house_space", { _org: orgId });
      const spaceId = await createClientRow(context as Ctx, { orgId, name: data.clientName, color: data.color, target: data.target });
      return { orgId, spaceId };
    } catch (e) {
      const db = await adminDb();
      await db.from("orgs").delete().eq("id", orgId).eq("created_by", context.userId);
      throw e;
    }
}

export const createAgencyWithClient = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ agencyName: z.string().trim().min(1).max(120), clientName: z.string().trim().min(1).max(120), color, target: z.number().int().min(0).max(10000).nullable().optional() }).parse(i))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx); await limited(context as Ctx, true);
    return createSoloAgency(context as Ctx, data);
  });

export const getReportBranding = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ scope: scopeInput }).parse(i ?? {}))
  .handler(async ({ data, context }) => {
    await feature(context as Ctx);
    const { data: profile } = await context.supabase.from("profiles").select("agency_name,brand_color,brand_logo_url").eq("id", context.userId).maybeSingle();
    const profileBrand = { name: profile?.agency_name, color: profile?.brand_color, logoUrl: profile?.brand_logo_url };
    if (!data.scope) return resolveReportBranding(null, null, profileBrand);
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context as Ctx, data.scope, "read");
    const [{ data: client }, { data: agency }] = await Promise.all([
      r.read.from("spaces").select("name,brand_color,brand_logo_path").eq("id", data.scope.spaceId).eq("org_id", data.scope.orgId).maybeSingle(),
      r.read.from("orgs").select("name,brand_color,brand_logo_path").eq("id", data.scope.orgId).maybeSingle(),
    ]);
    const [clientLogo, agencyLogo] = await Promise.all([sign(client?.brand_logo_path), sign(agency?.brand_logo_path)]);
    return resolveReportBranding(client ? { name: client.name, color: client.brand_color, logoUrl: clientLogo } : null, agency ? { name: agency.name, color: agency.brand_color, logoUrl: agencyLogo } : null, profileBrand);
  });

// Keep the picker rule beside its server consumers so direct calls cannot bypass the 500 cap.
export function pickerIds(ids: string[]) { return cleanMoveSelection(ids); }
