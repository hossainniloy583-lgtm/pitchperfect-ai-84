/**
 * Pure SSRF checks for server-side link previews. Every hostname is resolved and every address
 * (and every redirect target) must pass before anything is fetched.
 */
const BLOCKED_NAMES = new Set([
  "localhost", "metadata", "metadata.google.internal", "metadata.goog", "instance-data", "instance-data.ec2.internal",
  "metadata.azure.com", "metadata.packet.net", "kubernetes.default", "kubernetes.default.svc",
]);
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet", ".home.arpa", ".localdomain", ".svc", ".cluster.local"];

function ipv4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every(n => n >= 0 && n <= 255) ? parts : null;
}

export function isBlockedIpv4(ip: string): boolean {
  const p = ipv4Parts(ip);
  if (!p) return true;
  const [a, b, c] = p as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true; // this-network, private, loopback, multicast/reserved
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 169 && b === 254) return true; // link-local incl. 169.254.169.254 metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol assignments, TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  return false;
}

/** Expands an IPv6 address into eight 16-bit groups; null when it cannot be parsed. */
function ipv6Groups(raw: string): number[] | null {
  let ip = (raw.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0] ?? "");
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4) {
    const p = ipv4Parts(v4[1] ?? "");
    if (!p) return null;
    ip = ip.slice(0, ip.length - (v4[1] ?? "").length) + `${((p[0]! << 8) | p[1]!).toString(16)}:${((p[2]! << 8) | p[3]!).toString(16)}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s ? s.split(":").map(h => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN)) : []);
  const head = parse(halves[0] ?? "");
  let groups = head;
  if (halves.length === 2) {
    const rest = parse(halves[1] ?? "");
    const fill = 8 - head.length - rest.length;
    if (fill < 1) return null;
    groups = [...head, ...Array<number>(fill).fill(0), ...rest];
  }
  return groups.length === 8 && groups.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? groups : null;
}

export function isBlockedIpv6(ip: string): boolean {
  const g = ipv6Groups(ip);
  if (!g) return true;
  const [a, b] = g as [number, number];
  if (g.every(n => n === 0)) return true; // ::
  if (g.slice(0, 7).every(n => n === 0) && g[7] === 1) return true; // ::1
  if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((a & 0xffc0) === 0xfe80 || (a & 0xffc0) === 0xfec0) return true; // link-local, site-local
  if ((a & 0xff00) === 0xff00) return true; // multicast
  if (a === 0x2001 && b === 0x0db8) return true; // documentation
  const embedded = `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  if (g.slice(0, 5).every(n => n === 0) && (g[5] === 0xffff || g[5] === 0)) return isBlockedIpv4(embedded); // v4-mapped / v4-compatible
  if (a === 0x64 && b === 0xff9b) return isBlockedIpv4(embedded); // NAT64
  if (a === 0x2002) return isBlockedIpv4(`${b >> 8}.${b & 255}.${g[2]! >> 8}.${g[2]! & 255}`); // 6to4
  return false;
}

export function isBlockedAddress(ip: string) {
  return ip.includes(":") ? isBlockedIpv6(ip) : isBlockedIpv4(ip);
}

export type UrlCheck = { ok: true; url: URL; literal: boolean } | { ok: false; reason: string };

/** http/https only, standard ports, no credentials, no internal names; IP literals are checked here. */
export function checkPreviewUrl(raw: string | URL): UrlCheck {
  let url: URL;
  try { url = typeof raw === "string" ? new URL(raw) : new URL(raw.toString()); } catch { return { ok: false, reason: "invalid_url" }; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "scheme" };
  if (url.username || url.password) return { ok: false, reason: "credentials" };
  if (url.port && !((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443"))) return { ok: false, reason: "port" };
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, reason: "host" };
  const bracketed = host.startsWith("[");
  const bare = host.replace(/^\[|\]$/g, "");
  if (bracketed || bare.includes(":")) return isBlockedIpv6(bare) ? { ok: false, reason: "private_address" } : { ok: true, url, literal: true };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) return isBlockedIpv4(bare) ? { ok: false, reason: "private_address" } : { ok: true, url, literal: true };
  if (BLOCKED_NAMES.has(bare) || BLOCKED_SUFFIXES.some(s => bare.endsWith(s)) || !bare.includes(".")) return { ok: false, reason: "internal_host" };
  return { ok: true, url, literal: false };
}

/** First `max` distinct http(s) links in a message body, trailing punctuation trimmed. */
export function extractLinks(body: string, max = 2): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    let link = m[0].replace(/[.,;:!?]+$/, "");
    while (/[)\]}]$/.test(link) && (link.match(/[([{]/g)?.length ?? 0) < (link.match(/[)\]}]/g)?.length ?? 0)) link = link.slice(0, -1);
    if (link.length > 2048 || out.includes(link)) continue;
    out.push(link);
    if (out.length >= max) break;
  }
  return out;
}
