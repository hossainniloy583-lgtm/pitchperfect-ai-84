export type ApprovalKind = "outreach" | "leads" | "reports";
export type ApprovalStage = "draft" | "manager" | "client" | "complete" | "rejected" | "invalidated";

export function managerRequired(settings: ApprovalKind[], kind: ApprovalKind): boolean {
  return settings.includes(kind);
}

export function assertManagerDecision(input: {
  stage: ApprovalStage;
  actorId: string;
  authorId: string;
  role: string;
  decision: "approved" | "rejected";
}): ApprovalStage {
  if (input.stage !== "manager") throw new Error("Approval steps must run in order");
  if (!["owner", "admin", "manager"].includes(input.role)) throw new Error("Manager or admin required");
  if (input.actorId === input.authorId) throw new Error("You cannot approve your own item");
  return input.decision === "approved" ? "client" : "rejected";
}

export function assertClientDecision(stage: ApprovalStage): ApprovalStage {
  if (stage !== "client") throw new Error("Manager approval must come first");
  return "complete";
}

export function invalidateOnEdit(hashBefore: string | null, hashAfter: string): ApprovalStage | null {
  return hashBefore !== null && hashBefore !== hashAfter ? "invalidated" : null;
}
