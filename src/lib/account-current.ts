// Agency A1b: the current account outside React (client-safe, no React imports). The URL (?account=&account_org=)
// wins over the remembered choice in localStorage, exactly like useAccountScope. Used by the server-function
// middleware (x-rover-account header) and by the query cache hash, so every cached query is per account.
import { hashKey, type QueryKey } from "@tanstack/react-query";

export const ACCOUNT_STORE = "rover.account";
export const ACCOUNT_HEADER = "x-rover-account";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type AccountRef = { orgId: string; spaceId: string };

export function parseAccountRef(org: unknown, space: unknown): AccountRef | null {
  return typeof org === "string" && typeof space === "string" && UUID.test(org) && UUID.test(space) ? { orgId: org, spaceId: space } : null;
}

/** Header value <orgId>:<spaceId>; anything malformed is ignored (= Personal). */
export function encodeAccountHeader(a: AccountRef | null): string | null {
  return a ? `${a.orgId}:${a.spaceId}` : null;
}
export function decodeAccountHeader(v: string | null | undefined): AccountRef | null {
  if (!v || v.length > 80) return null;
  const [org, space, extra] = v.split(":");
  return extra === undefined ? parseAccountRef(org, space) : null;
}

export function readCurrentAccount(): AccountRef | null {
  if (typeof window === "undefined") return null;
  try {
    const p = new URLSearchParams(window.location.search);
    // TanStack Router JSON-encodes string search values ("\"uuid\""); accept both forms.
    const clean = (v: string | null) => (v ? v.replace(/^"|"$/g, "") : v);
    const fromUrl = parseAccountRef(clean(p.get("account_org")), clean(p.get("account")));
    if (fromUrl) return fromUrl;
    const s = JSON.parse(window.localStorage.getItem(ACCOUNT_STORE) ?? "null") as { orgId?: unknown; spaceId?: unknown } | null;
    return s ? parseAccountRef(s.orgId, s.spaceId) : null;
  } catch {
    return null;
  }
}

export function accountCacheKey(a: AccountRef | null = readCurrentAccount()): string {
  return a ? `client:${a.spaceId}` : "personal";
}

/** Query cache hash: the account is part of every key, so one account's data can never answer another's query. */
export function scopedQueryKeyHash(key: QueryKey, account: string): string {
  return hashKey([account, ...key]);
}
