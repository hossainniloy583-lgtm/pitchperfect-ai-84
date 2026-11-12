import type { Scope } from "./rover-scope";

export type SuppressionEntry = { id: string; kind: "email" | "domain"; value_hash: string; display: string; org_id: string | null; space_id: string | null; created_by: string; created_at: string };
export type SuppressionReason = "personal list" | "org list" | "client list";

export function normalizeSuppressionValue(kind: "email" | "domain", value: string) {
  const normalized = value.trim().toLowerCase();
  if (kind === "email") {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) throw new Error("Invalid suppressed email");
    return normalized;
  }
  let host = normalized.replace(/^https?:\/\//, "").split("/")[0]!.replace(/^www\./, "").replace(/\.$/, "");
  if (!/^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) throw new Error("Invalid suppressed domain");
  return host;
}

export function maskSuppressedEmail(email: string) {
  const normalized = normalizeSuppressionValue("email", email);
  const [local, domain] = normalized.split("@") as [string, string];
  return `${local.slice(0, 1)}***@${domain}`;
}

export function domainCandidates(email?: string | null, domain?: string | null) {
  const candidates = new Set<string>();
  for (const raw of [domain, email?.split("@")[1]]) {
    if (!raw) continue;
    try {
      const host = normalizeSuppressionValue("domain", raw);
      const parts = host.split(".");
      for (let i = 0; i < parts.length - 1; i++) candidates.add(parts.slice(i).join("."));
    } catch { /* Unknown domains simply do not match. */ }
  }
  return [...candidates];
}

export function matchSuppression(entries: Pick<SuppressionEntry, "kind" | "value_hash" | "display" | "org_id" | "space_id">[], input: { email?: string | null | undefined; domain?: string | null | undefined; emailHash?: string | null | undefined }, scope: Scope): SuppressionReason | null {
  const domains = domainCandidates(input.email, input.domain);
  const matches = entries.filter(entry => {
    if (entry.kind === "email" && input.emailHash && entry.value_hash === input.emailHash) return true;
    return entry.kind === "domain" && domains.includes(entry.display);
  });
  if (scope.kind === "client" && matches.some(entry => entry.space_id === scope.spaceId)) return "client list";
  if (matches.some(entry => entry.org_id)) return "org list";
  return matches.length ? "personal list" : null;
}

/** Small RFC-style CSV reader: accepts email/domain columns or kind,value rows. */
export function parseSuppressionCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const source = text.replace(/^\uFEFF/, "").slice(0, 1_000_000);
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (char === '"' && quoted && source[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) rows.push(row); row = [];
    } else cell += char;
  }
  if (quoted) throw new Error("CSV has an unclosed quote");
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  if (!rows.length || rows.length > 501) throw new Error("CSV must contain 1–500 entries");
  const header = rows[0]!.map(value => value.toLowerCase());
  const hasHeader = header.includes("email") || header.includes("domain") || header.includes("kind") || header.includes("type");
  const body = hasHeader ? rows.slice(1) : rows;
  const entries: { kind: "email" | "domain"; value: string }[] = [];
  for (const values of body) {
    let kind: "email" | "domain"; let value: string;
    if (hasHeader && (header.includes("kind") || header.includes("type"))) {
      kind = (header.includes("kind") ? values[header.indexOf("kind")] : values[header.indexOf("type")])?.toLowerCase() as "email" | "domain";
      value = values[header.indexOf("value")] ?? "";
    } else if (hasHeader && header.includes("email") && values[header.indexOf("email")]) {
      kind = "email"; value = values[header.indexOf("email")]!;
    } else if (hasHeader && header.includes("domain") && values[header.indexOf("domain")]) {
      kind = "domain"; value = values[header.indexOf("domain")]!;
    } else if (values[0]?.toLowerCase() === "email" || values[0]?.toLowerCase() === "domain") {
      kind = values[0].toLowerCase() as "email" | "domain"; value = values[1] ?? "";
    } else {
      value = values[0] ?? ""; kind = value.includes("@") ? "email" : "domain";
    }
    if (kind !== "email" && kind !== "domain") throw new Error("CSV kind must be email or domain");
    entries.push({ kind, value: normalizeSuppressionValue(kind, value) });
  }
  if (!entries.length) throw new Error("CSV contains no entries");
  return entries;
}
