import { Fragment, useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, Hash, Lock, Plus, Send, Smile, Pencil, Trash2, MessageSquare, Pin, Bookmark, Search, Users, MoreHorizontal, Paperclip, CheckCircle2, ListTodo, FileText, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChatMarkdown } from "@/components/chat-markdown";
import { CHAT_EMOJIS, channelLabel, groupMessage, mentionedIds, mentionOptions, unreadDivider, type ChatMessage } from "@/lib/chat-ui";
import { createChannel, deleteMessage, editMessage, getMessages, getPresence, listChannels, markRead, sendMessage, toggleReaction, updatePresence, getThread, pin, unpin, save, unsave } from "@/lib/chat.functions";
import { subscribeChatChanges } from "@/lib/chat-realtime";
import { ChatFile } from "./workspace-chat-files";
import { ChatPanels, type ChatPanel } from "./workspace-chat-panels";
import { WorkspaceMessageTask } from "./workspace-message-task";
import { PersonAvatar } from "./person-avatar";
import { KnowledgeReceipt } from "./knowledge-receipt";
import { useInboxBadge } from "./workspace-inbox";
import { useWorkspacePeople } from "@/hooks/use-workspace-people";
import { hasRoverMention } from "@/lib/agents/workspace-ladder";
import { RoverAuthor, RoverThinking, useRover } from "./workspace-rover";
import { LinkPreviewList, PipelineUpdatesAuthor, UpdateCard } from "./workspace-connect";
import { isRoverDm, readCard, readPreviews } from "@/lib/connect";
import { extractLinks } from "@/lib/link-safety";
import { removeLinkPreview, requestLinkPreviews } from "@/lib/connect.functions";
import type { getWorkspace, listWorkspaceOrgs } from "@/lib/workspaces.functions";

type Props = {
  orgId: string; orgs: Awaited<ReturnType<typeof listWorkspaceOrgs>>;
  workspace?: Awaited<ReturnType<typeof getWorkspace>> | undefined;
  channelId?: string | undefined; messageId?: string | undefined; threadId?: string | undefined;
  onOrg: (id: string) => unknown; onChannel: (id?: string, message?: string) => unknown;
  onSpace: (id: string) => unknown; onInvite: () => void;
  onTasks: (id: string) => unknown; onDocs: (id: string) => unknown; onMyWork: () => unknown; onOpenTask: (id: string) => unknown;
  onInbox: () => unknown; onSearch: () => unknown; onProfile: (userId: string) => unknown; onSettings?: () => unknown;
};
const emojis = CHAT_EMOJIS;
type Cursor = { createdAt: string; id: string } | undefined;

export function WorkspaceChat({ orgId, orgs, workspace, channelId, messageId, threadId, onOrg, onChannel, onSpace, onInvite, onTasks, onDocs, onMyWork, onOpenTask, onInbox, onSearch, onProfile, onSettings }: Props) {
  const client = useQueryClient();
  const unreadInbox = useInboxBadge(orgId);
  const { byId: directory } = useWorkspacePeople(orgId);
  const channels = useQuery({ queryKey: ["chat-channels", orgId], queryFn: () => listChannels({ data: { orgId } }) });
  const data = channels.data;
  const channel = data?.channels.find(c => c.id === channelId) ?? (!channelId ? data?.channels.find(c => c.name === "general") ?? data?.channels[0] : undefined);
  const id = channel?.id;
  const roverDm = channel ? isRoverDm(channel) : false;
  const userId = data?.userId ?? "";
  const people = data?.people ?? [];
  const members = channel?.members.map(m => m.user_id) ?? [];
  const ownMember = channel?.members.find(m => m.user_id === userId);
  const wholeChannel = members.length <= 50 || ownMember?.role === "admin" || workspace?.role === "owner" || workspace?.role === "admin";
  const messages = useInfiniteQuery({
    queryKey: ["chat-messages", id], enabled: Boolean(id), initialPageParam: undefined as Cursor,
    queryFn: ({ pageParam }) => { if (!id) throw new Error("Choose a channel."); return getMessages({ data: { channelId: id, ...(pageParam ? { cursor: pageParam } : {}) } }); },
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const presence = useQuery({ queryKey: ["chat-presence", id], enabled: Boolean(id), queryFn: () => { if (!id) throw new Error("Choose a channel."); return getPresence({ data: { channelId: id } }); }, refetchInterval: 4000 });
  const dmPresence = useQueries({ queries: (data?.channels.filter(c => c.kind === "dm" || c.kind === "group_dm") ?? []).map(c => ({ queryKey: ["chat-presence", c.id], queryFn: () => getPresence({ data: { channelId: c.id } }), refetchInterval: 20000 })) });
  const [panel, setPanel] = useState<ChatPanel>();
  const [parent, setParent] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const [pending, setPending] = useState<ChatMessage[]>([]);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<string>();
  const [editBody, setEditBody] = useState("");
  const [reacting, setReacting] = useState<string>();
  const [dialog, setDialog] = useState(false);
  const [taskMessage, setTaskMessage] = useState<ChatMessage>();
  const [createdTasks, setCreatedTasks] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"public" | "private">("public");
  const [busy, setBusy] = useState(false);
  const [readAt, setReadAt] = useState<{ id: string; at: string | null }>();
  const bottom = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const typingAt = useRef(0);
  const [caret, setCaret] = useState(0);
  const mention = body.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
  const canRover = Boolean(workspace && workspace.role !== "guest");
  const rover = useRover(id);
  const options = mention ? mentionOptions(mention[1] ?? "", people, members, wholeChannel, canRover) : [];
  const rows = [...new Map((messages.data?.pages.flatMap(p => p.messages) ?? []).map(m => [m.id, m])).values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const threadSummaries = useQueries({ queries: rows.map(m => ({ queryKey: ["chat-thread", "summary", m.id], queryFn: () => getThread({ data: { messageId: m.id } }), enabled: !m.deleted_at, staleTime: 15000 })) });
  const pinIds = messages.data?.pages[0]?.pinIds ?? [];
  const saved = messages.data?.pages[0]?.saved ?? [];
  const moderator = ownMember?.role === "admin" || (channel?.kind === "public" && ["owner", "admin"].includes(workspace?.role ?? ""));
  const canCreateTask = Boolean(workspace && workspace.role !== "guest" && workspace.spaces.length);
  const all: ChatMessage[] = [...rows, ...pending.filter(m => m.channel_id === id)];
  const unread = unreadDivider(all, readAt && readAt.id === id ? readAt.at : messages.data?.pages[0]?.lastRead, userId);
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ["chat-channels", orgId] }), client.invalidateQueries({ queryKey: ["chat-messages", id] }), client.invalidateQueries({ queryKey: ["chat-presence", id] })]);
  async function action(fn: () => Promise<unknown>) { try { await fn(); await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save."); } }

  useEffect(() => {
    let disposed = false; let stop: (() => unknown) | undefined;
    // The private user topic carries no channel IDs: refetch only authorized reads.
    void subscribeChatChanges(() => { void client.invalidateQueries({ queryKey: ["chat-channels"] }); void client.invalidateQueries({ queryKey: ["chat-messages"] }); void client.invalidateQueries({ queryKey: ["chat-presence"] }); void client.invalidateQueries({ queryKey: ["chat-thread"] }); void client.invalidateQueries({ queryKey: ["chat-search"] }); void client.invalidateQueries({ queryKey: ["rover-runs"] }); }).then(cleanup => { if (disposed) cleanup(); else stop = cleanup; }).catch(() => { toast.error("Live updates unavailable. Reconnecting with periodic refresh."); });
    const timer = setInterval(() => { if (document.visibilityState === "visible") { void client.invalidateQueries({ queryKey: ["chat-channels", orgId] }); void client.invalidateQueries({ queryKey: ["chat-messages"] }); } }, 15000);
    return () => { disposed = true; stop?.(); clearInterval(timer); };
  }, [client, orgId]);

  useEffect(() => {
    if (!id || !messages.data) return;
    setReadAt(old => old?.id === id ? old : { id, at: messages.data.pages[0]?.lastRead ?? null });
    const read = () => { if (document.visibilityState === "visible" && (window.innerWidth >= 768 || channelId)) void markRead({ data: { channelId: id } }).then(() => client.invalidateQueries({ queryKey: ["chat-channels", orgId] })).catch(() => {}); };
    read(); window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [id, channelId, messages.isSuccess, rows.at(-1)?.id, client, orgId]);

  useEffect(() => {
    if (!id || (window.innerWidth < 768 && !channelId)) return;
    const heartbeat = () => { if (document.visibilityState === "visible") void updatePresence({ data: { channelId: id, typing: false } }).catch(() => {}); };
    heartbeat(); const timer = setInterval(heartbeat, 20000);
    return () => { clearInterval(timer); void updatePresence({ data: { channelId: id, typing: false } }).catch(() => {}); };
  }, [id, channelId]);
  useEffect(() => { setBody(""); setEditing(undefined); setReacting(undefined); setPanel(undefined); }, [id]);
  // Inbox thread replies open straight into the thread panel for that root message.
  useEffect(() => { if (!threadId || !id) return; setParent(threadId); setPanel("thread"); }, [threadId, id]);
  useEffect(() => { if (messages.data?.pages.length === 1) bottom.current?.scrollIntoView({ block: "nearest" }); }, [id, rows.length, pending.length, messages.data?.pages.length]);
  useEffect(() => { if (!messageId) return; const node = document.getElementById(`chat-${messageId}`); if (node) { node.scrollIntoView({ block: "center" }); setHighlight(messageId); const timer = setTimeout(() => setHighlight(undefined), 4000); return () => clearTimeout(timer); } if (messages.hasNextPage && !messages.isFetchingNextPage) void messages.fetchNextPage(); return undefined; }, [messageId, rows.length, messages.hasNextPage, messages.isFetchingNextPage]);
  useEffect(() => { function keys(e: KeyboardEvent) { if (e.key === "Escape") { setPanel(undefined); setReacting(undefined); setEditing(undefined); } if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); const items = data?.channels ?? []; const next = items[(items.findIndex(c => c.id === id) + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]; if (next) onChannel(next.id); } } window.addEventListener("keydown", keys); return () => window.removeEventListener("keydown", keys); }, [data, id, onChannel]);

  async function deliver(item: ChatMessage) {
    setPending(p => p.map(m => m.id === item.id ? { ...m, pending: "sending" } : m));
    try {
      const result = await sendMessage({ data: { channelId: item.channel_id, body: item.body, mentions: item.mentions } });
      await client.invalidateQueries({ queryKey: ["chat-messages", item.channel_id] });
      setPending(p => p.filter(m => m.id !== item.id));
      const sentId = result && typeof result === "object" && !Array.isArray(result) && typeof result["id"] === "string" ? result["id"] : undefined;
      if (sentId && canRover && hasRoverMention(item.body)) void rover.summon(sentId, sentId);
      if (sentId && extractLinks(item.body).length) void previews(sentId);
      await client.invalidateQueries({ queryKey: ["chat-channels", orgId] });
    } catch (e) { setPending(p => p.map(m => m.id === item.id ? { ...m, pending: "failed" } : m)); toast.error(e instanceof Error ? e.message : "Message not sent."); }
  }
  // Link previews are fetched server-side for the author's own message; failures only skip the card.
  async function previews(messageId: string) {
    try { const r = await requestLinkPreviews({ data: { messageId } }); if (r.count) await client.invalidateQueries({ queryKey: ["chat-messages"] }); if (r.state === "rate_limited") toast.info("Too many link previews right now. Try again in a minute."); } catch { /* previews are optional */ }
  }
  function send() {
    if (!id || !body.trim() || channel?.archived_at) return;
    const item: ChatMessage = { id: crypto.randomUUID(), org_id: orgId, channel_id: id, body: body.trim(), author_id: userId, author_kind: "user", agent_id: null, parent_id: null, created_at: new Date().toISOString(), deleted_at: null, edited_at: null, mentions: mentionedIds(body, people, members), pending: "sending" };
    setPending(p => [...p, item]); setBody(""); void deliver(item);
  }
  const online = new Set([...presence.data ?? [], ...dmPresence.flatMap(p => p.data ?? [])].filter(p => Date.parse(p.online_until) > Date.now()).map(p => p.user_id));
  const typing = presence.data?.filter(p => p.user_id !== userId && Date.parse(p.typing_until) > Date.now()).map(p => people.find(person => person.user_id === p.user_id)?.label ?? "A teammate") ?? [];
  const label = channel ? channelLabel(channel, people, userId) : "Choose a channel";
  return <div className="flex h-[calc(100dvh-180px)] min-h-96 overflow-hidden rounded-lg border border-border bg-card">
    <aside aria-label="Chat navigation" className={`${channelId ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col overflow-y-auto border-r border-border p-4 md:w-60`}>
      <Select value={orgId} onValueChange={onOrg}><SelectTrigger aria-label="Chat organization"><SelectValue /></SelectTrigger><SelectContent className="app-theme">{orgs.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select>
      <div className="mt-3 space-y-0.5">
        <Button variant="ghost" className="w-full justify-start" onClick={onInbox}><Bell /><span className="min-w-0 flex-1 text-left">Inbox</span>{unreadInbox > 0 && <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground" aria-label={`${unreadInbox} unread`}>{unreadInbox > 99 ? "99+" : unreadInbox}</span>}</Button>
        <Button variant="ghost" className="w-full justify-start text-muted-foreground" onClick={onSearch}><Search /><span className="min-w-0 flex-1 text-left">Search</span><kbd className="font-mono text-[10px]">⌘K</kbd></Button>
        {onSettings && <Button variant="ghost" className="w-full justify-start text-muted-foreground" onClick={onSettings}><Settings /><span className="min-w-0 flex-1 text-left">Workspace settings</span></Button>}
        {userId && <Button variant="ghost" className="w-full justify-start" onClick={() => onProfile(userId)}><PersonAvatar name={directory.get(userId)?.name ?? "You"} url={directory.get(userId)?.avatarUrl} size="xs" /><span className="min-w-0 flex-1 truncate text-left">{directory.get(userId)?.name ?? "Your profile"}</span>{directory.get(userId)?.status?.emoji && <span aria-label="Your status">{directory.get(userId)?.status?.emoji}</span>}</Button>}
      </div>
      <h2 className="shell-label mt-7 mb-2 text-muted-foreground">Channels</h2>
      {channels.isPending && <p className="text-sm text-muted-foreground">Loading channels…</p>}
      {channels.error && <p role="alert" className="text-sm text-destructive">{channels.error.message}<Button variant="ghost" onClick={() => channels.refetch()}>Retry</Button></p>}
      {data?.channels.filter(c => c.kind === "public" || c.kind === "private").map(c => <Button key={c.id} variant="ghost" onClick={() => onChannel(c.id)} className={`my-0.5 w-full justify-start ${c.id === id ? "bg-accent text-primary" : "text-muted-foreground"}`}>{c.kind === "private" ? <Lock /> : <Hash />}<span className="min-w-0 flex-1 truncate text-left">{c.name}</span>{c.mention_count > 0 && <span className="text-xs text-warning">@{c.mention_count}</span>}{c.unread_count > 0 && <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground">{c.unread_count}</span>}</Button>)}
      {workspace?.role !== "guest" && <Button variant="ghost" className="justify-start text-muted-foreground" onClick={() => setDialog(true)}><Plus />Add channel</Button>}
      <h2 className="shell-label mt-6 mb-2 text-muted-foreground">Direct messages</h2><Button variant="ghost" className="justify-start text-muted-foreground" onClick={() => setPanel("dm")}><Plus />New message</Button>
      {data?.channels.filter(c => c.kind === "dm" || c.kind === "group_dm").map(c => <Button key={c.id} variant="ghost" className="justify-start" onClick={() => onChannel(c.id)}><span className={`size-2 shrink-0 rounded-full ${c.members.some(m => m.user_id !== userId && online.has(m.user_id)) ? "bg-success" : "bg-muted"}`} /><span className="truncate">{channelLabel(c, people, userId)}</span>{c.unread_count > 0 && <span className="text-xs text-primary">{c.unread_count}</span>}</Button>)}
      <h2 className="shell-label mt-6 mb-2 text-muted-foreground">Work</h2>
      <Button variant="ghost" className="w-full justify-start" onClick={onMyWork}><CheckCircle2 /><span>My Work</span></Button>
      {workspace?.spaces.map(s => <div key={s.id} className="flex items-center gap-1"><Button variant="ghost" className="min-w-0 flex-1 justify-start" onClick={() => onSpace(s.id)}><Hash /><span className="truncate">{s.name}</span></Button><Button variant="ghost" size="icon" className="shrink-0" aria-label={`Tasks in ${s.name}`} title={`Tasks in ${s.name}`} onClick={() => onTasks(s.id)}><ListTodo /></Button><Button variant="ghost" size="icon" className="shrink-0" aria-label={`Docs in ${s.name}`} title={`Docs in ${s.name}`} onClick={() => onDocs(s.id)}><FileText /></Button></div>)}
    </aside>
    <section aria-label="Channel conversation" className={`${channelId ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-3 sm:px-4"><Button variant="ghost" size="icon" aria-label="Back to channels" className="shrink-0 md:hidden" onClick={() => onChannel(undefined)}><ArrowLeft /></Button>{channel?.kind === "dm" || channel?.kind === "group_dm" ? <Users className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : channel?.kind === "private" ? <Lock className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Hash className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}<div className="min-w-0"><h2 className="truncate font-semibold">{label}</h2>{channel?.topic && <p className="truncate text-xs text-muted-foreground">{channel.topic}</p>}</div><div className="ml-auto flex shrink-0 items-center gap-0.5"><Button variant="ghost" size="icon" aria-label="Search workspace" title="Search workspace (⌘K)" onClick={onSearch}><Search /></Button><Button variant="ghost" size="icon" aria-label="Pinned messages" title="Pinned messages" onClick={() => setPanel("pinned")}><Pin /></Button><Button variant="ghost" size="icon" aria-label="Saved messages" title="Saved messages" onClick={() => setPanel("saved")}><Bookmark /></Button><Button variant="ghost" size="sm" aria-label="Channel members" title="Channel members" onClick={() => setPanel("members")}><Users /><span>{members.length}</span></Button><Button variant="ghost" size="icon" aria-label="Channel menu" title="Channel menu" onClick={() => setPanel("settings")}><MoreHorizontal /></Button></div></header>
      {channelId && !channel && !channels.isPending && <p role="alert" className="p-6 text-muted-foreground">Channel unavailable.</p>}
      {channel?.archived_at && <p role="status" className="border-b border-border bg-muted px-5 py-3 text-sm">This channel is archived and read-only.</p>}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6" aria-label="Messages" role="log" aria-live="polite" aria-relevant="additions">
        {messages.hasNextPage && <Button variant="ghost" className="mb-4 w-full" disabled={messages.isFetchingNextPage} onClick={async () => { const node = list.current; const height = node?.scrollHeight ?? 0; await messages.fetchNextPage(); requestAnimationFrame(() => { if (node) node.scrollTop += node.scrollHeight - height; }); }}>Load earlier messages</Button>}
        {messages.isPending && id && <p className="text-sm text-muted-foreground">Loading messages…</p>}
        {messages.error && <p role="alert" className="text-destructive">{messages.error.message}<Button variant="ghost" onClick={() => messages.refetch()}>Retry</Button></p>}
        {channel?.name === "general" && !messages.hasNextPage && <div className="mb-6 border-b border-border py-5"><h3 className="text-lg font-semibold">Welcome to #general</h3><div className="mt-3 flex flex-wrap gap-2">{workspace && ["owner", "admin", "manager"].includes(workspace.role) && <Button variant="outline" size="sm" onClick={onInvite}>Invite your team</Button>}{workspace?.role !== "guest" && <Button variant="outline" size="sm" onClick={() => setDialog(true)}><Plus />Create a channel</Button>}</div></div>}
        {all.map((m, i) => { const previous = all[i - 1]; const grouped = groupMessage(previous, m); const mine = m.author_id === userId; const reactions = [...new Set(m.message_reactions?.map(r => r.emoji))]; return <Fragment key={m.id}>
          {(!previous || new Date(previous.created_at).toDateString() !== new Date(m.created_at).toDateString()) && <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" /><time>{new Date(m.created_at).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</time><span className="h-px flex-1 bg-border" /></div>}
          {i === unread && <div className="my-3 border-t border-warning pt-1 text-center text-xs text-warning">New messages</div>}
          <article id={`chat-${m.id}`} aria-label={`Message ${m.id}`} className={`group relative min-w-0 rounded-md px-2 py-2 hover:bg-accent/40 ${grouped ? "" : "mt-3"} ${highlight === m.id ? "bg-accent ring-2 ring-primary" : ""}`}>
            {!grouped && <div className="mb-1 flex flex-wrap items-center gap-2">{m.author_kind === "user" && m.author_id ? <button type="button" className="flex items-center gap-2 text-sm font-semibold hover:underline" onClick={() => m.author_id && onProfile(m.author_id)}><PersonAvatar name={people.find(p => p.user_id === m.author_id)?.label ?? "Teammate"} url={directory.get(m.author_id)?.avatarUrl} size="xs" />{people.find(p => p.user_id === m.author_id)?.label ?? "Teammate"}{directory.get(m.author_id)?.status?.emoji && <span className="font-normal" title={directory.get(m.author_id)?.status?.text ?? undefined}>{directory.get(m.author_id)?.status?.emoji}</span>}</button> : m.author_kind === "agent" ? <RoverAuthor /> : m.agent_id === "pipeline_updates" ? <PipelineUpdatesAuthor /> : <span className="text-sm font-semibold">Teammate</span>}<time className="font-mono text-[10px] text-muted-foreground">{new Date(m.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</time></div>}
            {m.deleted_at ? <p className="text-sm italic text-muted-foreground">Message deleted</p> : editing === m.id ? <form onSubmit={e => { e.preventDefault(); void action(async () => { await editMessage({ data: { messageId: m.id, body: editBody, mentions: mentionedIds(editBody, people, members) } }); setEditing(undefined); if (!m.previews_removed && extractLinks(editBody).length) void previews(m.id); }); }}><Textarea aria-label="Edit message" value={editBody} onChange={e => setEditBody(e.target.value)} maxLength={8000} /><div className="mt-2 flex gap-2"><Button size="sm" disabled={!editBody.trim()}>Save edit</Button><Button size="sm" variant="ghost" type="button" onClick={() => setEditing(undefined)}>Cancel</Button></div></form> : (() => { const card = m.author_kind === "system" ? readCard(m.card) : null; return card ? <UpdateCard card={card} userId={userId} /> : <div className="break-words text-sm [&_a]:text-primary [&_a]:underline [&_pre]:overflow-x-auto [&_p]:whitespace-pre-wrap"><ChatMarkdown body={m.body} mine={m.mentions.includes(userId)} />{m.edited_at && <span className="text-[10px] text-muted-foreground">edited</span>}<LinkPreviewList previews={readPreviews(m.link_previews)} canRemove={mine && m.author_kind === "user" && !channel?.archived_at} onRemove={() => void action(() => removeLinkPreview({ data: { messageId: m.id } }))} /></div>; })()}
            {m.author_kind === "agent" && <div className="mt-2 flex flex-wrap items-center gap-2"><KnowledgeReceipt ids={m.used_knowledge} /><ClientCitationReceipt ids={m.used_knowledge} /></div>}
            {!m.deleted_at && m.message_files?.map(file => <ChatFile key={file.id} file={file} />)}
            {!m.deleted_at && !m.pending && !channel?.archived_at && <div className="mt-1 flex gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"><Button size="icon" variant="ghost" className="size-7" aria-label="React to message" title="React" onClick={() => setReacting(reacting === m.id ? undefined : m.id)}><Smile /></Button>{!roverDm && <Button size="icon" variant="ghost" className="size-7" aria-label="Reply in thread" title="Reply in thread" onClick={() => { setParent(m.id); setPanel("thread"); }}><MessageSquare /></Button>}{canCreateTask && <Button size="icon" variant="ghost" className="size-7" aria-label="Create task" title="Create task" onClick={() => setTaskMessage(m)}><ListTodo /></Button>}{moderator && <Button size="icon" variant="ghost" className="size-7" aria-label={pinIds.includes(m.id) ? "Unpin message" : "Pin message"} title="Pin / unpin" onClick={() => action(() => (pinIds.includes(m.id) ? unpin : pin)({ data: { messageId: m.id } }))}><Pin className={pinIds.includes(m.id) ? "text-primary" : ""} /></Button>}<Button size="icon" variant="ghost" className="size-7" aria-label={saved.some(s => s.message_id === m.id) ? "Unsave message" : "Save message"} title="Save / unsave" onClick={() => action(() => (saved.some(s => s.message_id === m.id) ? unsave : save)({ data: { messageId: m.id } }))}><Bookmark className={saved.some(s => s.message_id === m.id) ? "text-primary" : ""} /></Button>{mine && <><Button size="icon" variant="ghost" className="size-7" aria-label="Edit message" title="Edit" onClick={() => { setEditing(m.id); setEditBody(m.body); }}><Pencil /></Button><Button size="icon" variant="ghost" className="size-7" aria-label="Delete message" title="Delete" onClick={() => { if (window.confirm("Delete this message?")) void action(() => deleteMessage({ data: { messageId: m.id } })); }}><Trash2 /></Button></>}</div>}
            {createdTasks[m.id] && <Button variant="outline" size="sm" className="mt-2" onClick={() => onOpenTask(createdTasks[m.id] as string)}><ListTodo />Open task</Button>}
            {reacting === m.id && <div aria-label="Emoji picker" className="my-2 grid max-w-72 grid-cols-7 gap-1">{emojis.map(emoji => <Button key={emoji} size="icon" variant="outline" aria-label={`React ${emoji}`} onClick={() => { setReacting(undefined); void action(() => toggleReaction({ data: { messageId: m.id, emoji } })); }}>{emoji}</Button>)}</div>}
            {reactions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{reactions.map(emoji => <Button key={emoji} variant="outline" size="sm" disabled={Boolean(channel?.archived_at)} aria-label={`${emoji} reaction`} aria-pressed={m.message_reactions?.some(r => r.emoji === emoji && r.user_id === userId)} className={m.message_reactions?.some(r => r.emoji === emoji && r.user_id === userId) ? "border-primary bg-accent text-primary" : ""} onClick={() => action(() => toggleReaction({ data: { messageId: m.id, emoji } }))}>{emoji} {m.message_reactions?.filter(r => r.emoji === emoji).length}</Button>)}</div>}
            {(() => { const summary = threadSummaries[rows.findIndex(row => row.id === m.id)]?.data; return summary?.replies.length ? <Button variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => { setParent(m.id); setPanel("thread"); }}>{summary.replies.length}{summary.nextCursor ? "+" : ""} replies · {new Date(summary.replies[0]?.created_at ?? m.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</Button> : null; })()}
            {!m.pending && rover.isThinking(m.id) && <RoverThinking />}
            {!m.pending && rover.runs.some(r => r.root_message_id === m.id && r.status === "waiting_approval") && <Button variant="outline" size="sm" className="mt-2 border-warning/50 text-warning" onClick={() => { setParent(m.id); setPanel("thread"); }}>Rover needs approval · Open thread</Button>}
            {m.pending === "sending" && <span className="text-xs text-muted-foreground">Sending…</span>}{m.pending === "failed" && <Button variant="outline" size="sm" className="mt-2 text-destructive" onClick={() => deliver(m)}>Retry send</Button>}
          </article>
        </Fragment>; })}<div ref={bottom} />
      </div>
      <div className="min-h-6 px-5 text-xs text-muted-foreground" aria-live="polite">{typing.length > 0 ? `${typing.join(", ")} ${typing.length === 1 ? "is" : "are"} typing…` : rover.isThinking() ? "Rover is thinking…" : ""}</div>
      {roverDm && <p role="status" className="mx-3 mb-3 rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground sm:mx-5">This is your private Rover DM. Rover posts your daily brief here. You can react, but not reply.</p>}
      {channel && !channel.archived_at && !roverDm && <form className="relative mx-3 mb-3 flex items-end gap-2 rounded-lg border border-border p-2 sm:mx-5" onSubmit={e => { e.preventDefault(); send(); }}>
        {options.length > 0 && <div role="listbox" aria-label="Mention suggestions" className="absolute right-0 bottom-full left-0 max-h-48 overflow-y-auto rounded-md border border-border bg-card p-1">{options.map(o => <Button type="button" variant="ghost" role="option" aria-selected={false} key={o.id} className="w-full justify-start" onClick={() => { const before = body.slice(0, caret).replace(/@[^\s@]*$/, `@${o.label} `); setBody(before + body.slice(caret)); setCaret(before.length); composer.current?.focus(); }}>@{o.label}</Button>)}</div>}
        <Textarea ref={composer} aria-label="Message" placeholder={`Message ${label}`} value={body} maxLength={8000} className="min-h-12 resize-none border-0 shadow-none" onSelect={e => setCaret(e.currentTarget.selectionStart)} onChange={e => { setBody(e.target.value); setCaret(e.target.selectionStart); if (id && Date.now() - typingAt.current > 3000) { typingAt.current = Date.now(); void updatePresence({ data: { channelId: id, typing: true } }).catch(() => {}); } }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } if (e.key === "Escape") setCaret(0); if (e.key === "ArrowUp" && !body) { const last = rows.filter(m => m.author_id === userId && !m.deleted_at).at(-1); if (last) { e.preventDefault(); setEditing(last.id); setEditBody(last.body); } } }} />
        <Button type="button" variant="ghost" size="icon" aria-label="Attach files" title="Attach files" onClick={() => setPanel("files")}><Paperclip /></Button><Button size="icon" aria-label="Send message" title="Send message" disabled={!body.trim()}><Send /></Button>
      </form>}
    </section>
    <ChatPanels panel={panel} close={() => setPanel(undefined)} orgId={orgId} userId={userId} role={workspace?.role ?? "member"} people={people} channels={data?.channels ?? []} channel={channel} parent={parent} rows={rows} pinIds={pinIds} saved={saved} refresh={refresh} jump={(target, msg) => onChannel(target || undefined, msg)} rover={rover} canRover={canRover} onOpenTask={onOpenTask} />
    {workspace && <WorkspaceMessageTask orgId={orgId} workspace={workspace} message={taskMessage} onClose={() => setTaskMessage(undefined)} onCreated={(sourceMessage, newTask) => { setCreatedTasks(current => ({ ...current, [sourceMessage]: newTask })); void client.invalidateQueries({ queryKey: ["work-tasks"] }); void client.invalidateQueries({ queryKey: ["my-work"] }); }} />}
    <Dialog open={dialog} onOpenChange={setDialog}><DialogContent className="app-theme"><DialogHeader><DialogTitle>Create a channel</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { const result = await createChannel({ data: { orgId, name, kind } }); await channels.refetch(); setDialog(false); setName(""); if (result && typeof result === "object" && !Array.isArray(result) && typeof result["id"] === "string") onChannel(result["id"]); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not create channel."); } finally { setBusy(false); } }}><label className="block text-sm" htmlFor="chat-channel-name">Name</label><Input id="chat-channel-name" value={name} onChange={e => setName(e.target.value)} pattern="[a-z0-9][a-z0-9_-]{0,59}" maxLength={60} required /><Select value={kind} onValueChange={(value: "public" | "private") => setKind(value)}><SelectTrigger aria-label="Channel visibility"><SelectValue /></SelectTrigger><SelectContent className="app-theme"><SelectItem value="public">Public</SelectItem><SelectItem value="private">Private</SelectItem></SelectContent></Select><Button disabled={busy || !name}>Create channel</Button></form></DialogContent></Dialog>
  </div>;
}

function ClientCitationReceipt({ ids }: { ids: string[] | null | undefined }) {
  const citations = [...new Set((ids ?? []).filter(id => /^(prospect|deal|activity):[0-9a-f-]{36}$/.test(id)))];
  if (!citations.length) return null;
  return <details className="text-xs text-muted-foreground"><summary className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-1 hover:text-foreground">Client receipts · {citations.length}</summary><ul className="mt-2 max-w-full space-y-1 rounded-lg border border-border bg-card p-3 font-mono text-[10px] break-all">{citations.map(id => <li key={id}>{id}</li>)}</ul></details>;
}