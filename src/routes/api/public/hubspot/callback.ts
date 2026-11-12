import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/hubspot/callback")({
  server: { handlers: { GET: async ({ request }) => {
    const url = new URL(request.url);
    const origin = url.origin;
    try {
      const code = url.searchParams.get("code"), state = url.searchParams.get("state");
      if (!code || !state || code.length > 4096 || state.length > 256) throw new Error("Invalid OAuth callback");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { completeHubSpotOAuth } = await import("@/lib/hubspot-oauth.server");
      await completeHubSpotOAuth(supabaseAdmin, code, state, `${origin}/api/public/hubspot/callback`, { clientId: process.env["HUBSPOT_CLIENT_ID"], clientSecret: process.env["HUBSPOT_CLIENT_SECRET"], encryptionKey: process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"] });
      return Response.redirect(`${origin}/agency?hubspot=connected`, 303);
    } catch {
      return Response.redirect(`${origin}/agency?hubspot=error`, 303);
    }
  } } },
});
