import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scopeInput } from "./rover-scope";
import type { SenderIdentity } from "./sender-identities";

const profile = z.object({
  id: z.string().uuid().optional(),
  fromName: z.string().trim().min(1).max(120),
  fromEmail: z.string().trim().email().max(320),
  replyTo: z.string().trim().email().max(320).nullable().optional(),
  signature: z.string().max(4000).default(""),
  physicalAddress: z.string().trim().max(1000).nullable().optional(),
  dailySendCap: z.number().int().min(1).max(10000).default(50),
  scope: scopeInput,
});

export const getSenderIdentities = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ scope: scopeInput }).parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const { resolveScope, applyScope } = await import("./rover-scope.server");
    const r = await resolveScope(context, data.scope, "read");
    const { data: identities, error } = await applyScope(r.read.from("sender_identities").select("id,user_id,org_id,space_id,from_name,from_email,reply_to,signature,physical_address,daily_send_cap,domain_verified,verified_at,created_at,updated_at").order("created_at"), r.scope, context.userId);
    if (error) throw new Error("Sender identities are unavailable.");
    return { identities: (identities ?? []) as SenderIdentity[], emailSendingConfigured: false };
  });

export const saveSenderIdentity = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => profile.parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    await resolveScope(context, data.scope, "edit");
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    const scope = data.scope ? { orgId: data.scope.orgId, spaceId: data.scope.spaceId } : {};
    const { data: result, error } = await context.supabase.rpc("client_sender_identity_command", { _action: "save", _data: { ...data, ...scope } });
    if (error) throw new Error(error.message);
    return result;
  });

export const setOutreachSenderIdentity = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ draftId: z.string().uuid(), identityId: z.string().uuid().nullable(), scope: scopeInput }).parse(input))
  .handler(async ({ data, context }) => {
    const { resolveScope } = await import("./rover-scope.server");
    await resolveScope(context, data.scope, "edit");
    const { enforceRateLimit } = await import("./rate-limit.server");
    await enforceRateLimit(context.userId, "write", undefined, true);
    const scope = data.scope ? { orgId: data.scope.orgId, spaceId: data.scope.spaceId } : {};
    const { data: result, error } = await context.supabase.rpc("client_sender_identity_command", { _action: "assign", _data: { draftId: data.draftId, identityId: data.identityId, ...scope } });
    if (error) throw new Error(error.message);
    return result;
  });
