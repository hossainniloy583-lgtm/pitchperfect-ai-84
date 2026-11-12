export function guestOnly(memberships: { role: string }[]): boolean {
  return memberships.length > 0 && memberships.every(m => m.role === "guest");
}

export function validDecision(decision: string, comment: string): boolean {
  return (decision === "approved" || (decision === "rejected" && comment.trim().length > 0)) && comment.length <= 2000;
}

export function portalFunctionAllowed(filename: string, name: string): boolean {
  if (filename.endsWith("client-reports.functions.ts") && name === "readPublicReport") return true;
  return filename.endsWith("portal.functions.ts") && ["getPortalAccess", "getPortalHome", "decideClientShare", "sendPortalChat"].includes(name);
}

export type SharedSnapshot = { company?: string; website?: string; industry?: string; location?: string; fitScore?: number; reason?: string; channel?: string; subject?: string; body?: string; contacts?: { name: string; email: string | null }[]; sender?: { id: string; fromName: string; fromEmail: string; replyTo: string | null; signature: string; physicalAddress: string | null; verified: boolean } | null };