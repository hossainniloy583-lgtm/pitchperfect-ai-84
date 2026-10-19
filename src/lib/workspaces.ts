export const WORKSPACE_ROLES = {
  owner: "Full organization control, billing and all spaces.",
  admin: "Manage members, invitations and all spaces; no ownership transfer.",
  manager: "Manage tasks and invite members or guests into assigned spaces.",
  member: "Create and update tasks and documents in assigned spaces.",
  guest: "Read-only access to exactly one client space.",
} as const;
export type WorkspaceRole = keyof typeof WORKSPACE_ROLES;
export type InviteRole = Exclude<WorkspaceRole, "owner">;
export const INVITE_DAYS = 7;
export function mayInvite(actor: WorkspaceRole, role: InviteRole) {
  return (
    actor === "owner" ||
    actor === "admin" ||
    (actor === "manager" && (role === "member" || role === "guest"))
  );
}
export function validateInviteSpaces(role: InviteRole, spaces: { id: string; kind: string }[]) {
  if (!spaces.length) throw new Error("Select at least one space.");
  if (new Set(spaces.map((s) => s.id)).size !== spaces.length)
    throw new Error("Duplicate spaces are not allowed.");
  if (role === "guest" && (spaces.length !== 1 || spaces[0]?.kind !== "client"))
    throw new Error("Guests need exactly one client space.");
}
export function inviteExpiresAt(now: Date) {
  return new Date(now.getTime() + INVITE_DAYS * 86400000);
}
