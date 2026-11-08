import { describe, expect, it, vi } from "vitest";
import { checkPreviewUrl, extractLinks, isBlockedAddress } from "../link-safety";
import { cachedPreview, fetchLinkPreview, parsePreviewHtml, previewMessage, type Resolver } from "../link-preview.server";
import { readPreviews } from "../connect";

const html = (head: string, type = "text/html; charset=utf-8", status = 200, headers: Record<string, string> = {}) =>
  new Response(`<!doctype html><html><head>${head}</head><body>hi</body></html>`, { status, headers: { "content-type": type, ...headers } });
const publicDns: Resolver = async () => ["93.184.216.34"];

describe("SSRF guard: addresses", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2002:7f00:1::1"])("refuses %s", ip => {
    expect(isBlockedAddress(ip)).toBe(true);
  });
  it.each(["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("allows public %s", ip => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe("SSRF guard: URLs", () => {
  it.each([
    ["ftp://example.com/a", "scheme"], ["javascript:alert(1)", "scheme"], ["file:///etc/passwd", "scheme"],
    ["http://example.com:8080/", "port"], ["https://example.com:8443/", "port"], ["http://user:pw@example.com/", "credentials"],
    ["http://127.0.0.1/", "private_address"], ["http://2130706433/", "private_address"], ["http://0x7f.0.0.1/", "private_address"],
    ["http://[::1]/", "private_address"], ["http://169.254.169.254/latest/meta-data", "private_address"], ["http://[::ffff:a9fe:a9fe]/", "private_address"],
    ["http://metadata.google.internal/computeMetadata/v1/", "internal_host"], ["http://localhost/", "internal_host"], ["http://db.local/", "internal_host"], ["http://intranet/", "internal_host"],
  ])("refuses %s (%s)", (url, reason) => {
    const r = checkPreviewUrl(url);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });
  it("allows standard public web URLs", () => {
    expect(checkPreviewUrl("https://example.com/page?x=1").ok).toBe(true);
    expect(checkPreviewUrl("http://example.com:80/").ok).toBe(true);
  });
  it("takes only the first two distinct links", () => {
    expect(extractLinks("a https://a.com/x), b (https://b.com/y). c https://c.com https://a.com/x")).toEqual(["https://a.com/x", "https://b.com/y"]);
    expect(extractLinks("no links, ftp://x.com and javascript:alert(1)")).toEqual([]);
  });
});

describe("fetchLinkPreview", () => {
  it("refuses a hostname that resolves to a private or metadata address before fetching", async () => {
    const fetcher = vi.fn();
    for (const ip of ["10.0.0.5", "169.254.169.254", "::1"]) {
      expect(await fetchLinkPreview("https://evil.example/", { resolve: async () => [ip], fetcher })).toEqual({ ok: false, reason: "private_address" });
    }
    expect(await fetchLinkPreview("https://mixed.example/", { resolve: async () => ["93.184.216.34", "127.0.0.1"], fetcher })).toEqual({ ok: false, reason: "private_address" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("re-checks every redirect: metadata IP, internal name and private DNS are refused", async () => {
    for (const location of ["http://169.254.169.254/latest/meta-data/", "http://metadata.google.internal/", "https://rebind.example/", "http://example.com:8080/"]) {
      const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { location } }));
      const resolve: Resolver = async host => (host === "rebind.example" ? ["192.168.0.10"] : ["93.184.216.34"]);
      const r = await fetchLinkPreview("https://start.example/", { resolve, fetcher: fetcher as never });
      expect(r.ok).toBe(false);
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it("follows at most 3 redirects", async () => {
    let n = 0;
    const fetcher = vi.fn(async () => new Response(null, { status: 301, headers: { location: `https://hop${++n}.example/` } }));
    expect(await fetchLinkPreview("https://start.example/", { resolve: publicDns, fetcher: fetcher as never })).toEqual({ ok: false, reason: "too_many_redirects" });
    expect(fetcher).toHaveBeenCalledTimes(4);
    let m = 0;
    const ok = vi.fn(async () => (++m <= 3 ? new Response(null, { status: 302, headers: { location: `/step${m}` } }) : html("<title>Arrived</title>")));
    expect(await fetchLinkPreview("https://start.example/", { resolve: publicDns, fetcher: ok as never })).toMatchObject({ ok: true, preview: { title: "Arrived" } });
  });

  it("enforces the timeout", async () => {
    const fetcher = (_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    const started = Date.now();
    expect(await fetchLinkPreview("https://slow.example/", { resolve: publicDns, fetcher: fetcher as never, timeoutMs: 60 })).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("enforces the 512 KB cap: large declared size is refused, long streams are cut off", async () => {
    const big = vi.fn(async () => html("<title>x</title>", "text/html", 200, { "content-length": String(600 * 1024) }));
    expect(await fetchLinkPreview("https://big.example/", { resolve: publicDns, fetcher: big as never })).toEqual({ ok: false, reason: "too_large" });
    // Title placed after 600 KB of padding is never read.
    const padded = vi.fn(async () => new Response(`<html><head>${"<!-- pad -->".repeat(60_000)}<title>Too far</title></head></html>`, { headers: { "content-type": "text/html" } }));
    expect(await fetchLinkPreview("https://padded.example/", { resolve: publicDns, fetcher: padded as never })).toEqual({ ok: false, reason: "no_metadata" });
  });

  it("reads only HTML", async () => {
    for (const type of ["application/json", "image/svg+xml", "application/octet-stream", ""]) {
      const fetcher = vi.fn(async () => html("<title>x</title>", type));
      expect(await fetchLinkPreview("https://example.com/", { resolve: publicDns, fetcher: fetcher as never })).toEqual({ ok: false, reason: "not_html" });
    }
  });
});

describe("parsing and rendering", () => {
  it("parses og/twitter tags and <title> as plain text; scripts never run or leak", () => {
    const parsed = parsePreviewHtml(`<html><head>
      <script>document.title = "hijacked"; window.x = 1</script>
      <title>Fallback &amp; title</title>
      <meta property="og:title" content="&lt;script&gt;alert(1)&lt;/script&gt;Real &amp; Co">
      <meta name="twitter:description" content="<b>Bold</b> claim">
      <meta property="og:site_name" content="Example">
      <meta property="og:image" content="javascript:alert(1)">
    </head></html>`, "https://example.com/a");
    expect(parsed.title).toBe("alert(1)Real & Co");
    expect(parsed.description).toBe("Bold claim");
    expect(parsed.site_name).toBe("Example");
    expect(parsed.image_url).toBeNull();
    expect(JSON.stringify(parsed)).not.toMatch(/<|hijacked/);
  });

  it("keeps images only when https and public", () => {
    expect(parsePreviewHtml(`<meta property="og:title" content="t"><meta property="og:image" content="/img.png">`, "https://example.com/").image_url).toBe("https://example.com/img.png");
    expect(parsePreviewHtml(`<meta property="og:title" content="t"><meta property="og:image" content="http://example.com/a.png">`, "https://example.com/").image_url).toBeNull();
    expect(parsePreviewHtml(`<meta property="og:title" content="t"><meta property="og:image" content="https://169.254.169.254/a.png">`, "https://example.com/").image_url).toBeNull();
    expect(readPreviews([{ url: "https://a.com", title: "A", description: null, site_name: null, image_url: "http://a.com/x.png" }, { url: "javascript:alert(1)", title: "x" }])).toEqual([{ url: "https://a.com", title: "A", description: null, site_name: null, image_url: null }]);
  });
});

/** Minimal in-memory stand-in for the two tables and RPC the preview code touches. */
function fakeDb(state: { cache: Record<string, any>; message: any; setting?: boolean; allowed?: boolean; updates: any[] }) {
  const table = (name: string) => {
    const filters: Record<string, unknown> = {};
    const q: any = {
      select: () => q, eq: (k: string, v: unknown) => { filters[k] = v; return q; },
      maybeSingle: async () => {
        if (name === "link_preview_cache") return { data: state.cache[String(filters["url_hash"])] ?? null };
        if (name === "messages") return { data: state.message };
        if (name === "org_settings") return { data: state.setting === undefined ? null : { link_previews: state.setting } };
        return { data: null };
      },
      upsert: async (row: any) => { state.cache[row.url_hash] = row; return { error: null }; },
      update: (row: any) => { state.updates.push(row); return q; },
      then: (resolve: (v: unknown) => void) => resolve({ error: null }),
    };
    return q;
  };
  return { from: table, rpc: async () => ({ data: { allowed: state.allowed ?? true } }) } as any;
}

describe("cache, author-only and the org switch", () => {
  const message = { id: "m1", org_id: "o1", author_id: "u1", author_kind: "user", body: "look https://example.com/a", deleted_at: null, previews_removed: false };
  const preview = { url: "https://example.com/a", title: "A", description: "d", site_name: "Example", image_url: null };

  it("serves the second request from the 24 h cache", async () => {
    const state = { cache: {}, message, updates: [] as any[] };
    const fetchPreview = vi.fn(async () => ({ ok: true as const, preview }));
    const admin = fakeDb(state);
    expect((await cachedPreview("https://example.com/a", { admin, fetchPreview })).cached).toBe(false);
    expect((await cachedPreview("https://example.com/a", { admin, fetchPreview })).cached).toBe(true);
    expect(fetchPreview).toHaveBeenCalledTimes(1);
    // Expired after 24 h: fetched again.
    await cachedPreview("https://example.com/a", { admin, fetchPreview, now: () => Date.now() + 25 * 3600_000 });
    expect(fetchPreview).toHaveBeenCalledTimes(2);
  });

  it("does nothing when the organization turned previews off", async () => {
    const state = { cache: {}, message, setting: false, updates: [] as any[] };
    const fetchPreview = vi.fn();
    expect(await previewMessage(fakeDb(state), "u1", "m1", { admin: fakeDb(state), fetchPreview })).toEqual({ state: "disabled", previews: [] });
    expect(fetchPreview).not.toHaveBeenCalled();
    expect(state.updates).toEqual([]);
  });

  it("only the author can request previews; removed previews stay removed; the org rate limit stops fetching", async () => {
    const fetchPreview = vi.fn(async () => ({ ok: true as const, preview }));
    await expect(previewMessage(fakeDb({ cache: {}, message, updates: [] }), "someone-else", "m1", { admin: fakeDb({ cache: {}, message, updates: [] }), fetchPreview })).rejects.toThrow(/author/);
    const removed = { cache: {}, message: { ...message, previews_removed: true }, updates: [] as any[] };
    expect((await previewMessage(fakeDb(removed), "u1", "m1", { admin: fakeDb(removed), fetchPreview })).state).toBe("removed");
    const limited = { cache: {}, message, allowed: false, updates: [] as any[] };
    expect((await previewMessage(fakeDb(limited), "u1", "m1", { admin: fakeDb(limited), fetchPreview })).state).toBe("rate_limited");
    expect(fetchPreview).not.toHaveBeenCalled();
    const fine = { cache: {}, message, updates: [] as any[] };
    expect(await previewMessage(fakeDb(fine), "u1", "m1", { admin: fakeDb(fine), fetchPreview })).toEqual({ state: "done", previews: [preview] });
    expect(fine.updates).toEqual([{ link_previews: [preview] }]);
  });
});
