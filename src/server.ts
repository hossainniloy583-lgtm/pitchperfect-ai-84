import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

// Force HTTPS: redirect plain-HTTP requests (outside local dev) to HTTPS.
function httpsRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (isLocalHost(url.hostname)) return null;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded || url.protocol.replace(":", "");
  if (proto === "http") {
    url.protocol = "https:";
    return new Response(null, { status: 308, headers: { location: url.toString() } });
  }
  return null;
}

// Mark every Set-Cookie as Secure so cookies never travel over HTTP.
function secureCookies(headers: Headers, isLocal: boolean) {
  if (isLocal) return;
  const cookies = headers.getSetCookie?.() ?? [];
  if (!cookies.length) return;
  headers.delete("set-cookie");
  for (const c of cookies) {
    headers.append("set-cookie", /;\s*secure/i.test(c) ? c : `${c}; Secure`);
  }
}

function withSecurityHeaders(response: Response, request: Request): Response {
  const isLocal = isLocalHost(new URL(request.url).hostname);
  const res = new Response(response.body, response);
  const h = res.headers;
  if (!isLocal) {
    h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  // Auto-upgrade any stray http:// subresource instead of showing mixed-content warnings.
  if ((h.get("content-type") ?? "").includes("text/html") && !isLocal) {
    h.set("Content-Security-Policy", "upgrade-insecure-requests; block-all-mixed-content");
  }
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  secureCookies(h, isLocal);
  return res;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const redirect = httpsRedirect(request);
    if (redirect) return withSecurityHeaders(redirect, request);
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response), request);
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        request,
      );
    }
  },
};
