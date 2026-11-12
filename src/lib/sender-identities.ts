import type { Scope } from "./rover-scope";

export type SenderIdentity = {
  id: string;
  user_id: string;
  org_id: string | null;
  space_id: string | null;
  from_name: string;
  from_email: string;
  reply_to: string | null;
  signature: string;
  physical_address: string | null;
  daily_send_cap: number;
  domain_verified: boolean;
};

export function identityInScope(identity: Pick<SenderIdentity, "user_id" | "org_id" | "space_id">, scope: Scope, userId: string) {
  if (scope.kind === "client") return identity.org_id === scope.orgId && identity.space_id === scope.spaceId;
  return identity.user_id === userId && identity.org_id === null && identity.space_id === null;
}

export function senderDomain(email: string) {
  return email.trim().toLowerCase().split("@")[1] ?? "";
}

export function identitySendBlock(identity: Pick<SenderIdentity, "domain_verified" | "daily_send_cap">, sentToday: number) {
  if (!identity.domain_verified) return "This sender domain is not verified. Verify it before sending.";
  if (sentToday >= identity.daily_send_cap) return `This sender identity has reached its daily cap of ${identity.daily_send_cap}.`;
  return null;
}
