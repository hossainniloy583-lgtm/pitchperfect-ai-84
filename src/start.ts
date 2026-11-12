import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { attachRoverAccount } from "./lib/account-header";
import { restrictPortalGuest } from "./lib/portal-access-middleware";
import { enforceOrgMfa } from "./lib/org-mfa-middleware";
import { enforceOrgSso } from "./lib/org-sso-middleware";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    // Client disconnected (navigation/reload) — not a real failure.
    if (
      (error instanceof Error || error instanceof DOMException) &&
      (error.name === "AbortError" ||
        error.message === "aborted" ||
        (error as { code?: string }).code === "ECONNRESET")
    ) {
      return new Response(null, { status: 499 });
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth, attachRoverAccount, restrictPortalGuest, enforceOrgMfa, enforceOrgSso],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));
