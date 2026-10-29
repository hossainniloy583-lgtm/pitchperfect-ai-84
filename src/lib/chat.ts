/** Client-safe validation only. Database RPCs independently enforce all permissions. */
export const CHAT_LIMITS = { messages: 20, reactions: 60, uploads: 30, fileBytes: 25 * 1024 * 1024, signedUrlSeconds: 600, pageSize: 50 } as const;
export type ChatRole = "owner" | "admin" | "manager" | "member" | "guest";
export type ChannelKind = "public" | "private" | "dm" | "group_dm";
export function cleanMessage(body: string) {
  const text = body.replace(/<[^>]*>/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "").trim();
  if (!text || text.length > 8000) throw new Error("Messages must contain 1–8000 characters.");
  return text;
}
export function channelSlug(name: string) {
  if (!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(name)) throw new Error("Use a lowercase channel slug, 1–60 characters.");
  return name;
}
export function canonicalDm(users: string[]) {
  const unique = [...new Set(users)].sort();
  if (unique.length < 2 || unique.length > 8) throw new Error("DMs need 2 people; group DMs need 3–8.");
  return unique.join(":");
}
export function canReadChannel(input: { orgMember: boolean; role: ChatRole; kind: ChannelKind; channelMember: boolean; inClientSpace: boolean }) {
  if (!input.orgMember || (input.role === "guest" && !input.inClientSpace)) return false;
  return input.kind === "public" && input.role !== "guest" ? true : input.channelMember;
}
const shortcodes = new Set([":thumbsup:", ":thumbsdown:", ":heart:", ":smile:", ":laughing:", ":tada:", ":eyes:", ":rocket:", ":white_check_mark:", ":fire:", ":thinking_face:", ":pray:", ":wave:", ":clap:"]);
export function validateEmoji(emoji: string) {
  if (emoji.length > 32 || (!shortcodes.has(emoji) && !/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\ufe0f?\u20e3)(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f)*$/u.test(emoji))) throw new Error("Choose a standard emoji reaction.");
  return emoji;
}
export const FILE_TYPES: Record<string, readonly string[]> = {
  png: ["image/png"], jpg: ["image/jpeg"], jpeg: ["image/jpeg"], gif: ["image/gif"], webp: ["image/webp"], avif: ["image/avif"],
  pdf: ["application/pdf"], doc: ["application/msword"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"], xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint"], pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  odt: ["application/vnd.oasis.opendocument.text"], ods: ["application/vnd.oasis.opendocument.spreadsheet"], odp: ["application/vnd.oasis.opendocument.presentation"],
  zip: ["application/zip", "application/x-zip-compressed"], txt: ["text/plain"], csv: ["text/csv", "text/plain"],
};
export function validateFile(name: string, mime: string, size: number) {
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-180);
  const extension = safeName.split(".").pop()?.toLowerCase() ?? "";
  if (!FILE_TYPES[extension]?.includes(mime) || !Number.isInteger(size) || size < 1 || size > CHAT_LIMITS.fileBytes) throw new Error("Unsupported file type or file larger than 25 MB.");
  return safeName;
}
export function filePathMatches(path: string, orgId: string, channelId: string) {
  return path.startsWith(`${orgId}/${channelId}/`) && /^[0-9a-f-]{36}-[a-zA-Z0-9._-]+$/.test(path.split("/")[2] ?? "") && path.split("/").length === 3;
}
export function validateMentions(ids: string[], members: string[], body: string, admin: boolean) {
  if (ids.some((id) => !members.includes(id))) throw new Error("Mentions must be channel members.");
  if (/@(channel|here)\b/i.test(body) && !admin && members.length > 50) throw new Error("Only channel admins can notify this whole channel.");
  return [...new Set(ids)];
}