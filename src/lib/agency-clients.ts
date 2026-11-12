// Rover Agency A1c: client-safe rules shared by the Clients UI, server functions and tests.
export const CLIENT_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const CLIENT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const MOVE_PICKER_LIMIT = 500;

export type LogoMeta = { name: string; type: string; size: number };
export function validateLogoMeta(file: LogoMeta): string | null {
  if (file.size < 1) return "Choose a non-empty image.";
  if (file.size > CLIENT_LOGO_MAX_BYTES) return "Logos can be up to 2 MB.";
  const ext = file.name.split(".").pop()?.toLowerCase();
  const expected = ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : null;
  if (!expected || file.type !== expected || !CLIENT_IMAGE_TYPES.includes(file.type as typeof CLIENT_IMAGE_TYPES[number])) return "Choose a PNG, JPEG or WebP image.";
  return null;
}

/** Verify the bytes too: a renamed HTML/SVG file is not an image. */
export function detectImageType(bytes: Uint8Array): typeof CLIENT_IMAGE_TYPES[number] | null {
  const starts = (values: number[], offset = 0) => values.every((v, i) => bytes[offset + i] === v);
  if (bytes.length >= 8 && starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (bytes.length >= 3 && starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (bytes.length >= 12 && starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export function validLogoPath(path: string, orgId: string, spaceId?: string): boolean {
  const prefix = spaceId ? `org/${orgId}/client-logos/${spaceId}/` : `org/${orgId}/agency-logo/`;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}[0-9a-f-]{36}\\.(png|jpe?g|webp)$`).test(path);
}

export function canCreateClient(role: string): boolean { return ["owner", "admin", "manager"].includes(role); }
export function canArchiveClient(role: string): boolean { return ["owner", "admin"].includes(role); }
export function canEditAgencyBranding(role: string): boolean { return ["owner", "admin"].includes(role); }
export function showWorkspaceRoverTab(role: string, kind: string): boolean { return role !== "guest" && kind === "client"; }
export function cleanMoveSelection(ids: string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length > MOVE_PICKER_LIMIT) throw new Error(`Choose up to ${MOVE_PICKER_LIMIT} prospects at a time.`);
  return unique;
}

export type BrandingInput = { name?: string | null | undefined; color?: string | null | undefined; logoUrl?: string | null | undefined };
export type ReportBranding = { name: string; color: string; logoUrl: string | null; source: "client" | "agency" | "profile" };
/** Per-field fallback keeps a client colour with an agency logo when only one client asset is set. */
export function resolveReportBranding(client: BrandingInput | null, agency: BrandingInput | null, profile: BrandingInput | null): ReportBranding {
  const clientSet = Boolean(client?.color || client?.logoUrl);
  const agencySet = Boolean(agency?.color || agency?.logoUrl);
  const source = clientSet ? "client" : agencySet ? "agency" : "profile";
  return {
    name: (source === "client" ? client?.name : source === "agency" ? agency?.name : profile?.name) || "Rover",
    color: client?.color || agency?.color || profile?.color || "#00398C",
    logoUrl: client?.logoUrl || agency?.logoUrl || profile?.logoUrl || null,
    source,
  };
}
