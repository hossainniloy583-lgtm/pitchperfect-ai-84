import { describe, expect, it } from "vitest";
import { firstDoneStatus, groupByStatus, isOverdue, optimisticMove, parseFilters, positionAt, serializeFilters, type UiStatus, type UiTask } from "../work-ui";

const a = "00000000-0000-4000-8000-00000000000a";
const b = "00000000-0000-4000-8000-00000000000b";
const statuses: UiStatus[] = [
  { id: b, name: "Done", color: "green", category: "done", position: 2 },
  { id: a, name: "To do", color: "gray", category: "todo", position: 1 },
];
const task = (id: string, status_id: string, position: number, due_date: string | null = null): UiTask => ({ id, status_id, position, due_date });

describe("task UI helpers", () => {
  it("groups rows in status order and position order", () => {
    const groups = groupByStatus([task("2", a, 20), task("1", a, 10), task("3", b, 1)], statuses);
    expect(groups.map(group => group.status.id)).toEqual([a, b]);
    expect(groups[0]?.tasks.map(row => row.id)).toEqual(["1", "2"]);
  });

  it("drops a task at a stable position between siblings", () => {
    expect(positionAt([{ position: 100 }, { position: 300 }], 1)).toBe(200);
    expect(positionAt([], 0)).toBe(1024);
  });

  it("moves optimistically and restores the original snapshot on rollback", () => {
    const original = [task("1", a, 1), task("2", a, 2)];
    const moved = optimisticMove(original, "1", b, 42);
    expect(moved.next[0]).toMatchObject({ id: "1", status_id: b, position: 42 });
    expect(moved.rollback()).toEqual(original);
    expect(moved.rollback()).not.toBe(original);
  });

  it("serializes and restores valid filters and list selection", () => {
    const raw = serializeFilters("board", { statusId: a, assigneeId: b, priority: "high", dueFrom: "2026-11-01", dueTo: "2026-11-30", search: " dental " }, a);
    expect(parseFilters(raw)).toEqual({ view: "board", listId: a, filters: { statusId: a, assigneeId: b, priority: "high", dueFrom: "2026-11-01", dueTo: "2026-11-30", search: "dental" } });
  });

  it("discards malformed stored preferences and caps search", () => {
    expect(parseFilters("not-json")).toEqual({ view: "list", filters: {} });
    const parsed = parseFilters(JSON.stringify({ view: "other", listId: "bad", filters: { statusId: "bad", priority: "critical", search: "x".repeat(150) } }));
    expect(parsed.view).toBe("list");
    expect(parsed.listId).toBeUndefined();
    expect(parsed.filters.statusId).toBeUndefined();
    expect(parsed.filters.priority).toBeUndefined();
    expect(parsed.filters.search).toHaveLength(100);
  });

  it("detects overdue dates in the user's timezone", () => {
    const now = new Date("2026-11-03T01:00:00Z");
    expect(isOverdue(task("1", a, 1, "2026-11-02"), "America/Los_Angeles", now)).toBe(false);
    expect(isOverdue(task("1", a, 1, "2026-11-02"), "Asia/Dhaka", now)).toBe(true);
    expect(isOverdue({ ...task("1", a, 1, "2026-11-01"), completed_at: now.toISOString() }, "UTC", now)).toBe(false);
  });

  it("finds the first done status in configured order", () => expect(firstDoneStatus(statuses)?.id).toBe(b));
});
