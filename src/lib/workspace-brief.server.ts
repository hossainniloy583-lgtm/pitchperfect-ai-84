import { briefDue, clientsNeedingYou, formatBrief, localParts, ROVER_DM_PREFIX, type BriefData } from "./connect";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
async function adminDb(): Promise<Admin> { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }

export type BriefState = "sent" | "already_sent" | "off" | "no_org" | "paused";

/** One read-only bot DM per user per org: dm_key "rover:<user>", the user as its only member. */
export async function ensureRoverDm(admin: Admin, orgId: string, userId: string) {
  const key = `${ROVER_DM_PREFIX}${userId}`;
  const find = async () => (await admin.from("channels").select("id").eq("org_id", orgId).eq("kind", "dm").eq("dm_key", key).maybeSingle()).data?.id;
  const found = await find();
  if (found) return found;
  const { data, error } = await admin.from("channels").insert({ org_id: orgId, name: `rover-${userId.slice(0, 8)}`, kind: "dm", created_by: userId, dm_key: key }).select("id").single();
  if (error || !data) { const again = await find(); if (again) return again; throw new Error("Rover DM unavailable."); }
  const { error: memberError } = await admin.from("channel_members").insert({ channel_id: data.id, org_id: orgId, user_id: userId });
  if (memberError && !/duplicate/i.test(memberError.message)) throw new Error("Rover DM unavailable.");
  return data.id;
}

/** The brief goes to the user's earliest non-guest organization. Guests get no brief. */
export async function briefOrg(admin: Admin, userId: string) {
  const { data } = await admin.from("members").select("org_id,role,created_at").eq("user_id", userId).neq("role", "guest").order("created_at").limit(1).maybeSingle();
  return data?.org_id ?? null;
}

export async function briefTimezone(admin: Admin, userId: string) {
  const [{ data: profile }, { data: desk }] = await Promise.all([
    admin.from("workspace_profiles").select("timezone").eq("user_id", userId).maybeSingle(),
    admin.from("desk_settings").select("timezone").eq("user_id", userId).maybeSingle(),
  ]);
  return profile?.timezone || desk?.timezone || "UTC";
}

/** Everything is filtered by the recipient's own id: their assignments, their notifications, their prospects and approvals. */
export async function buildBriefData(admin: Admin, userId: string, orgId: string, today: string, pipeline: (userId: string) => Promise<{ name: string; due: string | null }[]>): Promise<BriefData> {
  const [{ data: member }, { data: assigned }, mentions, approvals, artifacts, nextSteps] = await Promise.all([
    admin.from("members").select("role").eq("org_id", orgId).eq("user_id", userId).maybeSingle(),
    admin.from("tasks").select("id,title,due_date,space_id,task_assignees!inner(user_id)").eq("org_id", orgId).eq("task_assignees.user_id", userId).is("archived_at", null).is("completed_at", null).not("due_date", "is", null).lte("due_date", today).order("due_date").limit(100),
    admin.from("notifications").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("user_id", userId).in("kind", ["mention", "doc_mention"]).is("read_at", null).is("archived_at", null),
    admin.from("agent_action_approvals").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "pending"),
    admin.from("agent_artifacts").select("id", { count: "exact", head: true }).eq("user_id", userId).is("org_id", null).eq("status", "pending"),
    pipeline(userId),
  ]);
  if (!member || member.role === "guest") throw new Error("No brief for guests.");
  // An assignment only counts while the user can still open that space.
  let spaces = new Set<string>();
  if (!["owner", "admin"].includes(member.role)) {
    const { data } = await admin.from("space_members").select("space_id").eq("org_id", orgId).eq("user_id", userId);
    spaces = new Set((data ?? []).map(s => s.space_id));
  }
  const visible = (assigned ?? []).filter(t => ["owner", "admin"].includes(member.role) || spaces.has(t.space_id));
  const clients = await clientCounts(admin, userId, orgId, member.role, spaces, today);
  return {
    date: today,
    dueToday: visible.filter(t => t.due_date === today).map(t => ({ title: t.title })),
    overdue: visible.filter(t => t.due_date && t.due_date < today).map(t => ({ title: t.title, due: t.due_date as string })),
    unreadMentions: mentions.count ?? 0,
    nextSteps: nextSteps.slice(0, 15),
    approvals: (approvals.count ?? 0) + (artifacts.count ?? 0),
    clients,
  };
}

/**
 * Agency A1b: counts per client account the recipient can still open (owners/admins: every client; others: assigned
 * spaces). Only numbers leave here: follow-ups due on that client's prospects and the recipient's own pending approvals.
 */
async function clientCounts(admin: Admin, userId: string, orgId: string, role: string, assigned: Set<string>, today: string) {
  const { data: all } = await admin.from("spaces").select("id,name").eq("org_id", orgId).eq("kind", "client").is("archived_at", null).limit(200);
  const spaces = (all ?? []).filter(s => ["owner", "admin"].includes(role) || assigned.has(s.id));
  if (!spaces.length) return [];
  const ids = spaces.map(s => s.id);
  const [due, arts] = await Promise.all([
    admin.from("prospects").select("space_id").eq("org_id", orgId).in("space_id", ids).not("next_action_due", "is", null).lte("next_action_due", `${today}T23:59:59.999Z`).limit(5000),
    admin.from("agent_artifacts").select("space_id").eq("org_id", orgId).in("space_id", ids).eq("user_id", userId).eq("status", "pending").limit(5000),
  ]);
  const tally = (rows: { space_id: string | null }[] | null) => { const m = new Map<string, number>(); for (const r of rows ?? []) if (r.space_id) m.set(r.space_id, (m.get(r.space_id) ?? 0) + 1); return m; };
  return clientsNeedingYou(spaces, tally(due.data), tally(arts.data));
}

async function pipelineSteps(userId: string) {
  const { briefContext } = await import("./routines.server");
  const ctx = await briefContext(userId);
  return ctx.due.map(d => ({ name: d.name, due: d.due }));
}

type SendDeps = { admin?: Admin; now?: Date; orgId?: string; pipeline?: (userId: string) => Promise<{ name: string; due: string | null }[]>; guard?: (userId: string, orgId: string, channelId: string, body: string) => Promise<void> };

async function teamsGuard(userId: string, orgId: string, channelId: string, body: string) {
  const { enforceAction, ensureWorkspaceMission } = await import("./agents/guardrails.server");
  const missionId = await ensureWorkspaceMission(userId);
  const admin = await adminDb();
  const { data: channel } = await admin.from("channels").select("space_id").eq("id", channelId).eq("org_id", orgId).maybeSingle();
  await enforceAction(userId, missionId, "rover", "note_write", { body, audit: { orgId, spaceId: channel?.space_id ?? null, channelId } });
}

/** Sends at most one brief per user per local day (claimed in workspace_brief_log), respecting the off switch and Team pause. */
export async function sendWorkspaceBrief(userId: string, deps: SendDeps = {}): Promise<{ state: BriefState; channelId?: string }> {
  const admin = deps.admin ?? (await adminDb());
  const now = deps.now ?? new Date();
  const { data: settings } = await admin.from("notification_settings").select("daily_brief").eq("user_id", userId).maybeSingle();
  if (settings && settings.daily_brief === false) return { state: "off" };
  const orgId = deps.orgId ?? await briefOrg(admin, userId);
  if (!orgId) return { state: "no_org" };
  const { data: member } = await admin.from("members").select("role").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (!member || member.role === "guest") return { state: "no_org" };
  const today = localParts(now, await briefTimezone(admin, userId)).date;
  const { error: claim } = await admin.from("workspace_brief_log").insert({ user_id: userId, brief_date: today, org_id: orgId });
  if (claim) {
    if (/duplicate|unique/i.test(claim.message)) return { state: "already_sent" };
    throw new Error("Brief unavailable.");
  }
  try {
    const data = await buildBriefData(admin, userId, orgId, today, deps.pipeline ?? pipelineSteps);
    const body = formatBrief(data);
    const channelId = await ensureRoverDm(admin, orgId, userId);
    try { await (deps.guard ?? teamsGuard)(userId, orgId, channelId, body); } catch (e) {
      const { GuardrailStop } = await import("./agents/guardrails.server");
      if (e instanceof GuardrailStop) { await admin.from("workspace_brief_log").delete().eq("user_id", userId).eq("brief_date", today); return { state: "paused" }; }
      throw e;
    }
    const { data: msg, error } = await admin.from("messages").insert({ org_id: orgId, channel_id: channelId, author_id: null, author_kind: "agent", agent_id: "rover", body }).select("id").single();
    if (error || !msg) throw new Error("Brief unavailable.");
    await admin.from("workspace_brief_log").update({ message_id: msg.id }).eq("user_id", userId).eq("brief_date", today);
    return { state: "sent", channelId };
  } catch (e) {
    await admin.from("workspace_brief_log").delete().eq("user_id", userId).eq("brief_date", today).is("message_id", null);
    throw e;
  }
}

/** Cron-secured runner step: bounded batch of members whose local brief hour has passed. */
export async function runWorkspaceBriefs(now = new Date()) {
  const { withLease } = await import("./routines.server");
  return withLease("workspace-briefs", async () => {
    const admin = await adminDb();
    const start = Date.now();
    const { data: members } = await admin.from("members").select("user_id").neq("role", "guest").limit(1000);
    const users = [...new Set((members ?? []).map(m => m.user_id))];
    const { data: off } = await admin.from("notification_settings").select("user_id").eq("daily_brief", false).in("user_id", users.length ? users : ["00000000-0000-0000-0000-000000000000"]);
    const skip = new Set((off ?? []).map(o => o.user_id));
    let sent = 0;
    for (const userId of users) {
      if (sent >= 25 || Date.now() - start > 40000) break;
      if (skip.has(userId)) continue;
      const tz = await briefTimezone(admin, userId);
      if (!briefDue(now, tz)) continue;
      const { data: done } = await admin.from("workspace_brief_log").select("user_id").eq("user_id", userId).eq("brief_date", localParts(now, tz).date).maybeSingle();
      if (done) continue;
      try { if ((await sendWorkspaceBrief(userId, { admin, now })).state === "sent") sent++; } catch { /* one user's failure never blocks the batch */ }
    }
    return { sent };
  });
}
