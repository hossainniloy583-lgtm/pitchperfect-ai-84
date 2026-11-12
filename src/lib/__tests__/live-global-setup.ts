import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

/** Live-project teardown: this run's fixtures plus explicitly named fixtures abandoned for over 30 minutes. */
export default async function liveGlobalSetup() {
  const runStartedAt = new Date().toISOString();
  return async function cleanupLiveRunFixtures() {
    const url = process.env["SUPABASE_URL"], serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!url || !serviceKey) return; // The live tests skip themselves without a configured backend.
    const admin = createClient<Database>(url, serviceKey, { auth: { persistSession: false } });
    const expiredBefore = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    // Both conditions are required: a name match alone never selects an organization. The age window also
    // avoids deleting a fixture another live group is actively using; non-fixture names are never selected.
    const { data: fixtures, error } = await admin.from("orgs").select("id").ilike("name", "%fixture%")
      .or(`created_at.gte.${runStartedAt},created_at.lt.${expiredBefore}`);
    if (error) throw error;
    const ids = (fixtures ?? []).map(org => org.id);
    if (ids.length) {
      // Rover parent rows do not all cascade through organizations; remove them before workspace cleanup.
      await admin.from("usage_ledger").delete().in("org_id", ids);
      await admin.from("verifications").delete().in("org_id", ids);
      await admin.from("agent_missions").delete().in("org_id", ids);
      await admin.from("prospects").delete().in("org_id", ids);
      await cleanupWorkFixtureOrgs(admin, ids);
    }
  };
}
