import { describe, expect, it } from "vitest";
import { WORK_LIMITS, canReadWork, canWriteWork, cleanWorkText, groupMyWork, taskFilePathMatches, validateStatusMinimum, validateTaskFile, validateWorkPeople, workDateGroup } from "../work";
describe("work rules", () => {
  it("groups in the user's timezone across UTC midnight", () => {
    const now = new Date("2026-11-03T01:00:00Z");
    expect(workDateGroup("2026-11-02", "America/Los_Angeles", now)).toBe("Today");
    expect(workDateGroup("2026-11-02", "Asia/Dhaka", now)).toBe("Overdue");
    expect(workDateGroup("2026-11-08", "Asia/Dhaka", now)).toBe("This week");
    expect(workDateGroup("2026-11-09", "Asia/Dhaka", now)).toBe("Later");
    expect(workDateGroup(null, "Asia/Dhaka", now)).toBe("No date");
    expect(groupMyWork([{ due_date: null }], "UTC", now)["No date"]).toHaveLength(1);
  });
  it("uses calendar week, not the next seven days", () => expect(workDateGroup("2026-11-09", "UTC", new Date("2026-11-08T12:00:00Z"))).toBe("Later"));
  it("requires a todo status", () => expect(() => validateStatusMinimum([{ category: "active" }, { category: "done" }])).toThrow());
  it("requires a done status", () => expect(() => validateStatusMinimum([{ category: "todo" }])).toThrow());
  it("accepts both required categories", () => expect(validateStatusMinimum([{ category: "todo" }, { category: "done" }])).toHaveLength(2));
  it.each(["owner", "admin", "manager", "member", "guest"] as const)("%s visibility and write permissions", role => {
    expect(canReadWork({ role, spaceAccess: false, clientVisible: true })).toBe(false);
    expect(canReadWork({ role, spaceAccess: true, clientVisible: false })).toBe(role !== "guest");
    expect(canReadWork({ role, spaceAccess: true, clientVisible: true, internal: true })).toBe(role !== "guest");
    expect(canReadWork({ role, spaceAccess: true, clientVisible: true, parentVisible: false })).toBe(role !== "guest");
    expect(canReadWork({ role, spaceAccess: true, clientVisible: true })).toBe(true);
    expect(canWriteWork(role, "task")).toBe(role !== "guest");
    expect(canWriteWork(role, "comment")).toBe(true);
    expect(canWriteWork(role, "configure")).toBe(["owner", "admin", "manager"].includes(role));
  });
  it("assignees require staff space access", () => expect(() => validateWorkPeople(["g"], [{ id: "g", spaceAccess: true, role: "guest" }], true)).toThrow());
  it("mentions require space access but may include guests", () => {
    expect(validateWorkPeople(["g", "g"], [{ id: "g", spaceAccess: true, role: "guest" }])).toEqual(["g"]);
    expect(() => validateWorkPeople(["x"], [{ id: "x", spaceAccess: false, role: "member" }])).toThrow();
  });
  it("strips HTML and control characters", () => expect(cleanWorkText("<b>Task</b>\u0007", 300)).toBe("Task"));
  it("caps writes at 60/minute", () => expect(WORK_LIMITS.writes).toBe(60));
  it("caps comments at 20/minute", () => expect(WORK_LIMITS.comments).toBe(20));
  it("uses 25MB files and ten-minute signed URLs", () => {
    expect(WORK_LIMITS.fileBytes).toBe(26214400); expect(WORK_LIMITS.signedUrlSeconds).toBe(600);
    expect(validateTaskFile("x.pdf", "application/pdf", 26214400)).toBe("x.pdf");
    expect(() => validateTaskFile("x.pdf", "application/pdf", 26214401)).toThrow();
    expect(() => validateTaskFile("x.svg", "image/svg+xml", 1)).toThrow();
  });
  it("binds attachments to org and task", () => {
    const path = "org/tasks/task/00000000-0000-4000-8000-000000000001-x.pdf";
    expect(taskFilePathMatches(path, "org", "task")).toBe(true);
    expect(taskFilePathMatches(path, "foreign", "task")).toBe(false);
    expect(taskFilePathMatches(path, "org", "other")).toBe(false);
  });
});