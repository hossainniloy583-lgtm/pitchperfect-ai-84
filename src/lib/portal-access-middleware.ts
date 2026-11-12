import { createMiddleware } from "@tanstack/react-start";
import { guestOnly, portalFunctionAllowed } from "./portal";

// Endpoint protection, not only navigation: guest-only accounts cannot call internal Rover RPC wrappers.
export const restrictPortalGuest = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  if (!getRequestHeader("authorization")) return next();
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Access check unavailable.");
  const db = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: getRequestHeader("authorization") ?? "" } } });
  const { data: user, error } = await db.auth.getUser();
  if (error || !user.user) throw new Error("Unauthorized");
  const { data: memberships, error: membershipError } = await db.from("members").select("role").eq("user_id", user.user.id);
  if (membershipError) throw new Error("Workspace access check unavailable.");
  if (guestOnly(memberships ?? []) && !portalFunctionAllowed(serverFnMeta.filename, serverFnMeta.name)) throw new Error("Client guests can only access their portal.");
  return next();
});