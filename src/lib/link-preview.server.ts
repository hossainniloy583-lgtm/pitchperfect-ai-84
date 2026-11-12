import { Parser } from "htmlparser2";
import { checkPreviewUrl, extractLinks, isBlockedAddress } from "./link-safety";
import type { LinkPreview } from "./connect";

export const PREVIEW_LIMITS = { timeoutMs: 3000, maxBytes: 512 * 1024, maxRedirects: 3, perMessage: 2, orgPerMinute: 60, ttlMs: 24 * 3600_000, failedTtlMs: 3600_000 };

export type Resolver = (host: string, signal?: AbortSignal) => Promise<string[]>;
export type PreviewResult = { ok: true; preview: LinkPreview } | { ok: false; reason: string };

/** DNS over HTTPS (Workers have no resolver API). Every returned A/AAAA address must be public. */
export const dohResolve: Resolver = async (host, signal) => {
  const ask = async (type: "A" | "AAAA") => {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, ...(signal ? { signal } : {}) });
    if (!res.ok) throw new Error("dns_failed");
    const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (body.Answer ?? []).filter(a => a.type === (type === "A" ? 1 : 28)).map(a => a.data);
  };
  const [a, aaaa] = await Promise.all([ask("A"), ask("AAAA").catch(() => [] as string[])]);
  return [...a, ...aaaa];
};

/** TXT lookups for domain ownership use the same Workers-safe DNS-over-HTTPS provider. */
export const dohTxtResolve = async (host: string, signal?: AbortSignal) => {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=TXT`, { headers: { accept: "application/dns-json" }, ...(signal ? { signal } : {}) });
  if (!res.ok) throw new Error("dns_failed");
  const body = await res.json() as { Answer?: { type: number; data: string }[] };
  return (body.Answer ?? []).filter(answer => answer.type === 16).map(answer => answer.data);
};

const clean = (value: string | undefined, max: number) => {
  const text = (value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
};

/** Reads og:/twitter: meta tags and <title> with an HTML parser; nothing is executed and scripts are ignored. */
export function parsePreviewHtml(html: string, pageUrl: string): Omit<LinkPreview, "url"> {
  const meta: Record<string, string> = {};
  let inTitle = false, inScript = false, title = "";
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "script" || name === "style" || name === "noscript") inScript = true;
      if (name === "title") inTitle = true;
      if (name === "meta") {
        const key = (attrs["property"] ?? attrs["name"] ?? "").toLowerCase();
        if (key && attrs["content"] != null && !(key in meta) && /^(og:(title|description|site_name|image)|twitter:(title|description|image)|description)$/.test(key)) meta[key] = attrs["content"];
      }
    },
    ontext(text) { if (inTitle && !inScript && title.length < 1000) title += text; },
    onclosetag(name) { if (name === "title") inTitle = false; if (name === "script" || name === "style" || name === "noscript") inScript = false; },
  }, { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true });
  parser.write(html);
  parser.end();
  let image: string | null = null;
  const rawImage = meta["og:image"] ?? meta["twitter:image"];
  if (rawImage) {
    try {
      const resolved = new URL(rawImage.trim(), pageUrl);
      // Images load in the viewer's browser: https only, never an internal host.
      if (resolved.protocol === "https:" && checkPreviewUrl(resolved).ok) image = resolved.toString().slice(0, 2048);
    } catch { image = null; }
  }
  return {
    title: clean(meta["og:title"] ?? meta["twitter:title"] ?? title, 200),
    description: clean(meta["og:description"] ?? meta["twitter:description"] ?? meta["description"], 300),
    site_name: clean(meta["og:site_name"], 80) ?? clean(new URL(pageUrl).hostname.replace(/^www\./, ""), 80),
    image_url: image,
  };
}

async function readCapped(res: Response, maxBytes: number) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = maxBytes - size;
    chunks.push(value.byteLength > room ? value.slice(0, room) : value);
    size += Math.min(value.byteLength, room);
  }
  await reader.cancel().catch(() => undefined);
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

export type SafeFetchOpts = { resolve?: Resolver; fetcher?: typeof fetch; timeoutMs?: number; maxBytes?: number; maxRedirects?: number; userAgent?: string; allowUrl?: (url: URL) => boolean };
export type SafeFetchResult = { ok: true; url: string; html: string } | { ok: false; reason: string };

/**
 * Fetches one HTML page safely: re-validates scheme, port, hostname and every resolved address
 * before the first request and after each redirect (max 3); total timeout, byte cap, HTML only.
 * `allowUrl` is re-applied on every hop (e.g. same registrable domain for Knowledge websites).
 */
export async function safeFetchHtml(raw: string, opts: SafeFetchOpts = {}): Promise<SafeFetchResult> {
  const resolve = opts.resolve ?? dohResolve, fetcher = opts.fetcher ?? fetch;
  const maxBytes = opts.maxBytes ?? PREVIEW_LIMITS.maxBytes, maxRedirects = opts.maxRedirects ?? PREVIEW_LIMITS.maxRedirects;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? PREVIEW_LIMITS.timeoutMs);
  try {
    let current = raw;
    for (let hop = 0; ; hop++) {
      const check = checkPreviewUrl(current);
      if (!check.ok) return { ok: false, reason: check.reason };
      if (opts.allowUrl && !opts.allowUrl(check.url)) return { ok: false, reason: "off_site" };
      if (!check.literal) {
        const addresses = await resolve(check.url.hostname, controller.signal);
        if (!addresses.length) return { ok: false, reason: "unresolved" };
        if (addresses.some(isBlockedAddress)) return { ok: false, reason: "private_address" };
      }
      const res = await fetcher(check.url.toString(), { redirect: "manual", signal: controller.signal, headers: { "user-agent": opts.userAgent ?? "RoverLinkPreview/1.0 (+link previews)", accept: "text/html,application/xhtml+xml" } });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => undefined);
        const location = res.headers.get("location");
        if (!location) return { ok: false, reason: "bad_redirect" };
        if (hop + 1 > maxRedirects) return { ok: false, reason: "too_many_redirects" };
        current = new URL(location, check.url).toString();
        continue;
      }
      if (!res.ok) { await res.body?.cancel().catch(() => undefined); return { ok: false, reason: "http_status" }; }
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) { await res.body?.cancel().catch(() => undefined); return { ok: false, reason: "not_html" }; }
      const length = Number(res.headers.get("content-length") ?? "0");
      if (length > maxBytes) { await res.body?.cancel().catch(() => undefined); return { ok: false, reason: "too_large" }; }
      const html = await readCapped(res, maxBytes);
      return { ok: true, url: check.url.toString(), html };
    }
  } catch (e) {
    return { ok: false, reason: controller.signal.aborted ? "timeout" : e instanceof Error && e.message === "dns_failed" ? "unresolved" : "fetch_failed" };
  } finally {
    clearTimeout(timer);
  }
}

/** One link preview: safeFetchHtml, then og:/twitter:/<title> parsing. */
export async function fetchLinkPreview(raw: string, opts: SafeFetchOpts = {}): Promise<PreviewResult> {
  const page = await safeFetchHtml(raw, opts);
  if (!page.ok) return page;
  const parsed = parsePreviewHtml(page.html, page.url);
  if (!parsed.title && !parsed.description) return { ok: false, reason: "no_metadata" };
  return { ok: true, preview: { url: raw.slice(0, 2048), ...parsed } };
}

async function urlHash(url: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type CacheDeps = { admin: Admin; fetchPreview?: (url: string) => Promise<PreviewResult>; now?: () => number };

/** Cached per URL for 24 h (failures for 1 h) in the service-only cache table. */
export async function cachedPreview(url: string, deps: CacheDeps): Promise<{ preview: LinkPreview | null; cached: boolean }> {
  const now = deps.now?.() ?? Date.now();
  const hash = await urlHash(url);
  const { data: hit } = await deps.admin.from("link_preview_cache").select("*").eq("url_hash", hash).maybeSingle();
  if (hit && now - Date.parse(hit.fetched_at) < (hit.ok ? PREVIEW_LIMITS.ttlMs : PREVIEW_LIMITS.failedTtlMs)) {
    return { cached: true, preview: hit.ok ? { url, title: hit.title, description: hit.description, site_name: hit.site_name, image_url: hit.image_url } : null };
  }
  const result = await (deps.fetchPreview ?? (u => fetchLinkPreview(u)))(url);
  const row = result.ok
    ? { url_hash: hash, url: url.slice(0, 2048), ok: true, title: result.preview.title, description: result.preview.description, site_name: result.preview.site_name, image_url: result.preview.image_url, fetched_at: new Date(now).toISOString() }
    : { url_hash: hash, url: url.slice(0, 2048), ok: false, title: null, description: null, site_name: null, image_url: null, fetched_at: new Date(now).toISOString() };
  await deps.admin.from("link_preview_cache").upsert(row, { onConflict: "url_hash" });
  return { cached: false, preview: result.ok ? result.preview : null };
}

type UserDb = { from: (table: string) => any };
export type PreviewOutcome = { state: "disabled" | "removed" | "no_links" | "rate_limited" | "done"; previews: LinkPreview[] };

/**
 * Only the author (read through their own RLS client) can request previews for a message, the org
 * setting must allow them, and each preview counts against 60 per org per minute.
 */
export async function previewMessage(userDb: UserDb, userId: string, messageId: string, deps: CacheDeps): Promise<PreviewOutcome> {
  const { data: msg } = await userDb.from("messages").select("id,org_id,author_id,author_kind,body,deleted_at,previews_removed").eq("id", messageId).maybeSingle();
  if (!msg || msg.author_kind !== "user" || msg.author_id !== userId || msg.deleted_at) throw new Error("Only the author can add link previews.");
  if (msg.previews_removed) return { state: "removed", previews: [] };
  const { data: setting } = await userDb.from("org_settings").select("link_previews").eq("org_id", msg.org_id).maybeSingle();
  if (setting && setting.link_previews === false) return { state: "disabled", previews: [] };
  const links = extractLinks(String(msg.body), PREVIEW_LIMITS.perMessage);
  if (!links.length) return { state: "no_links", previews: [] };
  const previews: LinkPreview[] = [];
  let state: PreviewOutcome["state"] = "done";
  for (const link of links) {
    const { data: rate } = await deps.admin.rpc("consume_rate_limit", { _subject: `org:${msg.org_id}`, _action: "link_preview", _limit: PREVIEW_LIMITS.orgPerMinute, _window_seconds: 60 });
    if (!(rate as { allowed?: boolean } | null)?.allowed) { state = "rate_limited"; break; }
    const { preview } = await cachedPreview(link, deps);
    if (preview) previews.push(preview);
  }
  // Written only while the text is unchanged and the author has not removed previews.
  await deps.admin.from("messages").update({ link_previews: previews as never }).eq("id", msg.id).eq("previews_removed", false).eq("body", msg.body);
  return { state, previews };
}
