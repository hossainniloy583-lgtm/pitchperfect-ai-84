import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { SmoothScroll } from "@/components/smooth-scroll";
import { getPortalAccess } from "@/lib/portal.functions";
import { getMfaGate } from "@/lib/security.functions";
import { ACCOUNT_STORE } from "@/lib/account-current";
import { supabase } from "@/integrations/supabase/client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ location }) => {
    if (typeof window === "undefined" || location.pathname === "/portal" || location.pathname.startsWith("/report/")) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const search = location.search as Record<string, unknown>;
    const clean = (value: unknown) => typeof value === "string" ? value.replace(/^"|"$/g, "") : null;
    let orgId = clean(search["account_org"]);
    if (!orgId) {
      try { orgId = (JSON.parse(window.localStorage.getItem(ACCOUNT_STORE) ?? "null") as { orgId?: string } | null)?.orgId ?? null; } catch { orgId = null; }
    }
    const mfa = await getMfaGate({ data: { orgId: orgId ?? undefined } });
    if (mfa.required && !mfa.aal2) {
      if (location.pathname === "/settings") return; // Enrollment must remain reachable; portal access is org-scoped.
      const { redirect } = await import("@tanstack/react-router");
      throw redirect({ to: "/settings", search: { tab: "security" } });
    }
    const access = await getPortalAccess();
    if (access.guest) {
      const { redirect } = await import("@tanstack/react-router");
      throw redirect({ to: "/portal" });
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Rover — Know what to pitch before you reach out" },
      {
        name: "description",
        content:
          "Rover audits a prospect's digital presence, scores the opportunity and writes personalized outreach so you always have a reason to talk.",
      },
      { property: "og:site_name", content: "Rover" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Epilogue:wght@400;500;600;700;800&family=Urbanist:wght@400;500;600;700;800&family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500;600&display=swap",
      },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const APP_PREFIXES = [
  "/dashboard",
  "/workspace",
  "/team",
  "/verifier",
  "/knowledge",
  "/leads",
  "/pipeline",
  "/agency",
  "/prospects",
  "/outreach",
  "/settings",
  "/usage",
  "/onboarding",
];

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // App pages animate via the keyed wrapper inside AppShell; public pages
  // (landing, login, signup, pricing…) get the transition here.
  const isApp = APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <SmoothScroll />
      {isApp ? (
        <Outlet />
      ) : (
        <div key={pathname} className="page-enter">
          <Outlet />
        </div>
      )}
      <Toaster position="top-right" />
    </QueryClientProvider>
  );
}
