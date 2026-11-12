import { describe, expect, it } from "vitest";
import { cleanupWorkFixtureOrgs } from "./work-test-cleanup";

function cleanupHarness() {
  const deleted: Array<{ table: string; column: string }> = [];
  const admin = {
    storage: { from: () => ({ remove: async () => ({ error: null }) }) },
    from: (table: string) => {
      let operation = "";
      const builder = {
        select: () => { operation = "select"; return builder; },
        delete: () => { operation = "delete"; return builder; },
        in: async (column: string) => {
          if (operation === "delete") deleted.push({ table, column });
          if (table === "tasks" && operation === "select") return { data: [{ id: "fixture-task" }], error: null };
          if (table === "agent_missions" && operation === "select") return { data: [{ id: "fixture-mission" }], error: null };
          if (table === "org_api_keys" && operation === "select") return { data: [{ id: "fixture-key" }], error: null };
          return { data: table === "orgs" && operation === "select" ? [] : null, error: null };
        },
      };
      return builder;
    },
  };
  return { admin: admin as never, deleted };
}

describe("shared fixture organization cleanup", () => {
  it("removes Rover agent and A4b dependencies before deleting only the supplied organizations", async () => {
    const { admin, deleted } = cleanupHarness();
    await cleanupWorkFixtureOrgs(admin, ["fixture-org-a", "fixture-org-b"]);
    const tables = deleted.map(row => row.table);
    for (const table of [
      "agent_tasks", "agent_messages", "agent_artifacts", "agent_missions",
      "hubspot_connections", "hubspot_credentials", "hubspot_external_ids", "hubspot_oauth_states", "hubspot_sync_logs", "hubspot_sync_mappings",
      "sender_identities", "agency_portal_domains", "suppression_entries",
      "org_webhook_delivery_logs", "org_webhook_dispatches", "org_webhook_events", "org_webhook_endpoints", "org_api_key_usage", "org_api_keys",
      "org_telegram_notifications", "org_telegram_link_codes", "org_telegram_links",
    ]) expect(tables).toContain(table);
    expect(tables.indexOf("agent_step_reservations")).toBeLessThan(tables.indexOf("agent_missions"));
    expect(tables.indexOf("agent_missions")).toBeLessThan(tables.indexOf("orgs"));
    expect(deleted.at(-1)).toEqual({ table: "orgs", column: "id" });
    expect(deleted.find(row => row.table === "task_assignees")?.column).toBe("task_id");
    expect(deleted.find(row => row.table === "agent_step_reservations")?.column).toBe("mission_id");
    expect(deleted.find(row => row.table === "org_api_key_usage")?.column).toBe("key_id");
  });

  it("does not issue deletes without explicit organization ids", async () => {
    const { admin, deleted } = cleanupHarness();
    await cleanupWorkFixtureOrgs(admin, []);
    expect(deleted).toEqual([]);
  });
});
