// Rover Agency A1a: client accounts for the account switcher, the one-click move tool (and its reverse), and the
// explicit "copy my offers/proof/knowledge to this client" action. Moves run in SECURITY DEFINER RPCs as the caller,
// so the role checks and the all-children transaction live in the database.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const uuid = z.string().uuid();
const MOVE_BATCH = 500;

export type AgencyAccount = { orgId: string; orgName: string; role: string; spaceId: string; name: string; kind: "house" | "client"; color: string | null; archived: boolean };

/** Orgs where the caller is staff (never guest), each with "Our agency" and the client accounts they can access. */
export const listAgencyAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase;
    const { data: mem, error } = await db.from("members").select("org_id,role,orgs!members_org_id_fkey(name)").eq("user_id", context.userId).neq("role", "guest").limit(20);
    if (error) throw new Error("Agency accounts are unavailable. Please try again.");
    const orgs = ((mem ?? []) as unknown as { org_id: string; role: string; orgs: { name: string } | null }[]);
    if (!orgs.length) return { orgs: [] as { orgId: string; name: string; role: string }[], accounts: [] as AgencyAccount[] };
    // "Our agency" is created on first use.
    await Promise.all(orgs.map((o) => db.rpc("rover_house_space", { _org: o.org_id })));
    const { data: spaces } = await db.from("spaces").select("id,org_id,name,kind,is_house,brand_color,archived_at").in("org_id", orgs.map((o) => o.org_id)).order("name").limit(500);
    const accounts: AgencyAccount[] = [];
    for (const o of orgs) {
      for (const s of (spaces ?? []).filter((x) => x.org_id === o.org_id && (x.is_house || x.kind === "client"))) {
        // RLS on spaces already limits managers/members to their spaces; double-check with the same helper the data uses.
        const { data: ok } = await db.rpc("rover_scope_readable", { _org: o.org_id, _space: s.id });
        if (!ok) continue;
        accounts.push({ orgId: o.org_id, orgName: o.orgs?.name ?? "Workspace", role: o.role, spaceId: s.id, name: s.is_house ? "Our agency" : s.name, kind: s.is_house ? "house" : "client", color: s.brand_color, archived: Boolean(s.archived_at) });
      }
    }
    accounts.sort((a, b) => a.orgName.localeCompare(b.orgName) || (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "house" ? -1 : 1));
    return { orgs: orgs.map((o) => ({ orgId: o.org_id, name: o.orgs?.name ?? "Workspace", role: o.role })), accounts };
  });

type MoveResult = { moved: number; already: number; skipped: number };

function moveError(e: { message?: string } | null): never {
  const m = e?.message ?? "";
  throw new Error(/manager|owner|admin|Running|mission|500|client account/i.test(m) ? m : "Could not move these prospects.");
}

/**
 * Move the caller's own personal prospects (or a whole old Agency client workspace) into a client account.
 * Needs owner/admin/manager on that org. One all-or-nothing transaction of up to 500 prospects; idempotent; children follow.
 */
export const moveToClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ prospectIds: z.array(uuid).max(MOVE_BATCH).optional(), clientWorkspaceId: uuid.optional(), orgId: uuid, spaceId: uuid.optional() })
      .refine((v) => Boolean(v.prospectIds?.length) !== Boolean(v.clientWorkspaceId), "Choose prospects or one client workspace.")
      .refine((v) => Boolean(v.clientWorkspaceId || v.spaceId), "Choose a client account.")
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write");
    const db = context.supabase;
    let spaceId = data.spaceId ?? null;
    let ids = data.prospectIds ?? [];
    let tasks: { created: number; skipped: number } | null = null;
    if (data.clientWorkspaceId) {
      // Refuse before touching anything, so a too-large workspace never ends half-moved.
      const { count } = await db.from("prospects").select("id", { count: "exact", head: true }).eq("user_id", context.userId).is("org_id", null).eq("workspace_id", data.clientWorkspaceId);
      if ((count ?? 0) > MOVE_BATCH) throw new Error(`This client workspace has more than ${MOVE_BATCH} prospects. Move some from the Prospects list first, then move the workspace.`);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { moveClientWorkspace } = await import("./agency-move.server");
      const res = await moveClientWorkspace(db, context.userId, data.clientWorkspaceId, data.orgId, supabaseAdmin, spaceId);
      spaceId = res.spaceId;
      tasks = { created: res.created, skipped: res.skipped };
      const { data: rows } = await db.from("prospects").select("id").eq("user_id", context.userId).is("org_id", null).eq("workspace_id", data.clientWorkspaceId).limit(MOVE_BATCH);
      ids = (rows ?? []).map((r) => r.id);
    }
    let total: MoveResult = { moved: 0, already: 0, skipped: 0 };
    if (ids.length) {
      const { data: res, error } = await db.rpc("rover_move_to_client", { _ids: ids, _org: data.orgId, _space: spaceId! });
      if (error) moveError(error);
      total = res as MoveResult;
    }
    return { ...total, orgId: data.orgId, spaceId: spaceId!, tasks };
  });

/** Owners/admins send client prospects back to their original creator's personal scope. */
export const moveToPersonal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ prospectIds: z.array(uuid).min(1).max(MOVE_BATCH) }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write");
    const { data: res, error } = await context.supabase.rpc("rover_move_to_personal", { _ids: data.prospectIds });
    if (error) moveError(error);
    return res as MoveResult;
  });

/**
 * Explicit, separate from the move: copy the caller's personal offers / proof / confirmed knowledge INTO a client.
 * Copies, not links; idempotent per original and client. Offers/proof: members and above. Knowledge: owners/admins (K3 rule).
 */
export const copyPersonalToClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orgId: uuid, spaceId: uuid, offers: z.boolean().default(false), proof: z.boolean().default(false), knowledge: z.boolean().default(false) }).parse(i))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "heavy_write");
    const { resolveScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, { orgId: data.orgId, spaceId: data.spaceId }, "create");
    const { copyToClient } = await import("./agency-copy.server");
    return copyToClient(r, data);
  });
