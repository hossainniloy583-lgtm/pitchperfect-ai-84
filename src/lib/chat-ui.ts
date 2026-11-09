import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { CHAT_LIMITS, FILE_TYPES } from "./chat";

type Row<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
type MessageRow = Row<"messages">;
// Card and preview columns are server-written and absent on optimistic (pending) messages.
export type ChatMessage = Omit<MessageRow, "card" | "link_previews" | "previews_removed" | "used_knowledge"> & { used_knowledge?: string[] | undefined; card?: MessageRow["card"] | undefined; link_previews?: MessageRow["link_previews"] | undefined; previews_removed?: boolean | undefined; message_reactions?: Row<"message_reactions">[]; message_files?: Row<"message_files">[]; pending?: "sending" | "failed" };
export type ChatPerson = { user_id: string; label: string; role: string; spaceIds: string[] };
export const channelViewSchema = z.object({ id: z.string(), org_id: z.string(), space_id: z.string().nullable(), name: z.string(), kind: z.enum(["public", "private", "dm", "group_dm"]), topic: z.string(), archived_at: z.string().nullable(), created_by: z.string(), dm_key: z.string().nullable().optional(), members: z.array(z.object({ user_id: z.string(), role: z.string(), notify: z.string() })), unread_count: z.number(), mention_count: z.number() });
export type ChatChannel = z.infer<typeof channelViewSchema>;
export function safeChatUrl(url: string) {
  const value = url.trim();
  if (/^(https?:\/\/|mailto:)/i.test(value)) return value;
  return undefined;
}
export function groupMessage(previous: ChatMessage | undefined, current: ChatMessage) {
  if (!previous || previous.deleted_at || current.deleted_at) return false;
  const gap = Date.parse(current.created_at) - Date.parse(previous.created_at);
  return previous.author_id === current.author_id && previous.author_kind === current.author_kind && previous.agent_id === current.agent_id && gap >= 0 && gap <= 300000 && new Date(previous.created_at).toDateString() === new Date(current.created_at).toDateString();
}
export function unreadDivider(messages: ChatMessage[], lastRead: string | null | undefined, userId: string) {
  return messages.findIndex(m => !m.deleted_at && m.author_id !== userId && (!lastRead || Date.parse(m.created_at) > Date.parse(lastRead)));
}
/** `rover` is true only for members and above; guests never get the @Rover option (the server refuses them too). */
export function mentionOptions(query: string, people: ChatPerson[], memberIds: string[], wholeChannel: boolean, rover = false) {
  const term = query.toLowerCase();
  const list = people.filter(p => memberIds.includes(p.user_id) && p.label.toLowerCase().includes(term)).map(p => ({ id: p.user_id, label: p.label }));
  if (rover && "rover".includes(term)) list.unshift({ id: "rover", label: "Rover" });
  if (wholeChannel) for (const label of ["channel", "here"]) if (label.includes(term)) list.push({ id: label, label });
  return list.slice(0, 8);
}
export function mentionedIds(body: string, people: ChatPerson[], memberIds: string[]) {
  return people.filter(p => memberIds.includes(p.user_id) && body.includes(`@${p.label}`)).map(p => p.user_id);
}
export function channelLabel(channel: ChatChannel, people: ChatPerson[], userId: string) {
  if (channel.kind === "dm" && channel.dm_key?.startsWith("rover:")) return "Rover";
  return channel.kind === "dm" || channel.kind === "group_dm" ? channel.members.filter(m => m.user_id !== userId).map(m => people.find(p => p.user_id === m.user_id)?.label ?? `Member ${m.user_id.slice(0, 6)}`).join(", ") : channel.name;
}

export function dmPeople(people: ChatPerson[], userId: string, role: string, spaceIds: string[], query = "") {
  return people.filter(p => p.user_id !== userId && p.label.toLowerCase().includes(query.toLowerCase()) && (role !== "guest" || p.spaceIds.some(s => spaceIds.includes(s))));
}
export function fileRejection(file: { name: string; type: string; size: number }): string | undefined {
  if (file.size > CHAT_LIMITS.fileBytes) return "File exceeds the 25 MB limit.";
  if (file.size < 1) return "Empty files cannot be uploaded.";
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!FILE_TYPES[ext]) return "This file type is blocked. Choose an image, PDF, document, spreadsheet, ZIP or text file.";
  if (!FILE_TYPES[ext]?.includes(file.type)) return "File type does not match its extension.";
  return undefined;
}
export const CHAT_EMOJIS = ["👍", "👎", "❤️", "😀", "😂", "😊", "😍", "🤔", "😢", "😮", "🎉", "👀", "🚀", "🔥", "🙏", "👋", "👏", "💯", "💡", "📌", "🤝", "💪", "🙌", "🎯", "⭐", "🛠️", "📣", "🧠"];