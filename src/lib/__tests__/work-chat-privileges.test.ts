import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  `${process.cwd()}/drizzle/migrations/0048_workspace_work_chat_explicit_privileges.sql`,
  "utf8",
).replace(/--[^\n]*/g, "").toLowerCase();
const statements = sql.split(";").map(statement => statement.trim()).filter(Boolean);
const readable = [
  "tasks", "task_lists", "task_statuses", "task_assignees", "task_watchers",
  "task_checklist_items", "task_comments", "task_attachments", "task_activity",
  "message_task_links", "channels", "channel_members", "messages",
  "message_reactions", "message_files", "saved_items", "channel_pins", "chat_presence",
];
const serviceOnly = ["task_uploads", "chat_uploads"];

describe("work/chat explicit privilege regression", () => {
  it.each([...readable, ...serviceOnly])("%s removes default privileges before narrow grants", table => {
    const containsTable = (statement: string) => new RegExp(`\\bpublic\\.${table}\\b`).test(statement);
    const relevant = statements.filter(containsTable);
    expect(relevant[0]).toMatch(/^revoke all on .+ from public, anon, authenticated$/);
    expect(relevant.at(-1)).toMatch(/^grant all on .+ to service_role$/);
    const clientGrants = relevant.filter(statement => /^grant/.test(statement) && /to (?:anon|authenticated|public)\b/.test(statement));
    if (serviceOnly.includes(table)) {
      expect(clientGrants).toEqual([]);
    } else {
      expect(clientGrants).toHaveLength(1);
      expect(clientGrants[0]).toMatch(/^grant select on .+ to authenticated$/);
    }
  });
});