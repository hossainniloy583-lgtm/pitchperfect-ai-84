import type { Scope } from "./rover-scope";
import { formatClientPlaybook, playbookForScope, type ClientPlaybook } from "./client-playbooks";

/** Service-side runtime read, pinned to both org and space. Personal scope always returns an empty prompt. */
export async function loadClientPlaybook(scope: Scope): Promise<ClientPlaybook | null> {
  if (scope.kind !== "client") return null;
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data, error } = await db.from("agent_playbooks").select("id,org_id,assigned_space_id,name,description,icp,offer_angle,tone,banned_claims,channel_mix,steps,version,archived")
    .eq("org_id", scope.orgId).eq("assigned_space_id", scope.spaceId).eq("archived", false).limit(2);
  if (error) throw new Error("Client playbook unavailable.");
  return playbookForScope((data ?? []) as unknown as ClientPlaybook[], scope);
}

export async function clientPlaybookPrompt(scope: Scope): Promise<string> {
  return formatClientPlaybook(await loadClientPlaybook(scope));
}
