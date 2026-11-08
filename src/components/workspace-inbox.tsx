import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, Bell, CheckCheck, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DailyBriefControl } from "./workspace-connect";
import { PersonAvatar } from "@/components/person-avatar";
import { KIND_LABELS, KIND_VERBS, NOTIFICATION_KINDS, groupInbox, minutesToTime, safeTimeZone, timeToMinutes, type InboxFilter, type InboxItem, type InboxTarget, type NotificationKind } from "@/lib/inbox";
import { archiveNotifications, getNotificationSettings, inboxUnreadCount, listInbox, markAllNotificationsRead, markNotificationsRead, saveNotificationSettings } from "@/lib/inbox.functions";
import { subscribeWorkspaceNotices } from "@/lib/chat-realtime";

const FILTERS: { id: InboxFilter; label: string }[] = [{ id: "all", label: "All" }, { id: "mentions", label: "Mentions" }, { id: "assigned", label: "Assigned" }, { id: "unread", label: "Unread" }];
type Cursor = { createdAt: string; id: string } | null;

/** Unread badge for the workspace rail; refreshed by the body-free inbox notice. */
export function useInboxBadge(orgId: string) {
  const client = useQueryClient();
  const count = useQuery({ queryKey: ["inbox-count", orgId], queryFn: () => inboxUnreadCount({ data: { orgId } }), refetchInterval: 60_000 });
  useEffect(() => {
    let stop: (() => void) | undefined; let disposed = false;
    void subscribeWorkspaceNotices({ inbox: () => { void client.invalidateQueries({ queryKey: ["inbox-count"] }); void client.invalidateQueries({ queryKey: ["inbox"] }); } })
      .then(cleanup => { if (disposed) cleanup(); else stop = cleanup; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [client]);
  return count.data?.unread ?? 0;
}

export function WorkspaceInbox({ orgId, timezone, onBack, onOpen }: { orgId: string; timezone?: string | undefined; onBack: () => void; onOpen: (target: InboxTarget) => void }) {
  const client = useQueryClient();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [settings, setSettings] = useState(false);
  const unread = useInboxBadge(orgId);
  const inbox = useInfiniteQuery({
    queryKey: ["inbox", orgId, filter], initialPageParam: null as Cursor,
    queryFn: ({ pageParam }) => listInbox({ data: { orgId, filter, cursor: pageParam } }),
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const items = inbox.data?.pages.flatMap(p => p.items) ?? [];
  const tz = safeTimeZone(timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  useEffect(() => setSelected([]), [filter]);
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ["inbox"] }), client.invalidateQueries({ queryKey: ["inbox-count"] })]);
  async function run(fn: () => Promise<unknown>, ok?: string) { try { await fn(); await refresh(); setSelected([]); if (ok) toast.success(ok); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not update inbox."); } }
  function open(item: InboxItem) {
    if (!item.read_at) void markNotificationsRead({ data: { ids: [item.id] } }).then(refresh).catch(() => {});
    onOpen(item.target);
  }
  return <div className="rounded-lg border border-border bg-card">
    <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-3 sm:px-5">
      <Button variant="ghost" size="icon" aria-label="Back to chat" onClick={onBack}><ArrowLeft /></Button>
      <h2 className="flex items-center gap-2 font-semibold"><Bell className="size-4" />Inbox{unread > 0 && <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground">{unread}</span>}</h2>
      <div className="ml-auto flex gap-1">
        <Button variant="ghost" size="sm" disabled={!unread} onClick={() => void run(() => markAllNotificationsRead({ data: { orgId } }), "All caught up")}><CheckCheck />Mark all read</Button>
        <Button variant="ghost" size="icon" aria-label="Notification settings" title="Notification settings" onClick={() => setSettings(true)}><Settings2 /></Button>
      </div>
    </header>
    <div role="tablist" aria-label="Inbox filters" className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2 sm:px-5">
      {FILTERS.map(f => <Button key={f.id} role="tab" aria-selected={filter === f.id} variant={filter === f.id ? "secondary" : "ghost"} size="sm" onClick={() => setFilter(f.id)}>{f.label}</Button>)}
    </div>
    {selected.length > 0 && <div className="flex flex-wrap items-center gap-2 border-b border-border bg-accent/40 px-3 py-2 text-sm sm:px-5" role="region" aria-label="Bulk actions">
      <span>{selected.length} selected</span>
      <Button size="sm" variant="outline" onClick={() => void run(() => markNotificationsRead({ data: { ids: selected } }))}><CheckCheck />Mark read</Button>
      <Button size="sm" variant="outline" onClick={() => void run(() => archiveNotifications({ data: { ids: selected } }), "Archived")}><Archive />Archive</Button>
      <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
    </div>}
    <div className="min-h-64 px-1 py-2 sm:px-3">
      {inbox.isPending && <p className="px-4 py-10 text-center text-sm text-muted-foreground">Loading inbox…</p>}
      {inbox.error && <p role="alert" className="px-4 py-10 text-center text-sm text-destructive">{inbox.error.message} <Button variant="ghost" onClick={() => inbox.refetch()}>Retry</Button></p>}
      {!inbox.isPending && !inbox.error && !items.length && <div className="px-4 py-16 text-center"><Bell className="mx-auto mb-3 size-7 text-muted-foreground" /><p className="text-sm text-muted-foreground">{filter === "all" ? "You're all caught up." : "Nothing here for this filter."}</p></div>}
      {groupInbox(items, tz).map(group => <section key={group.label} aria-label={group.label}>
        <div className="flex items-center gap-3 px-3 pt-4 pb-1"><Checkbox aria-label={`Select all ${group.label.toLowerCase()}`} checked={group.items.every(i => selected.includes(i.id))} onCheckedChange={checked => setSelected(old => checked ? [...new Set([...old, ...group.items.map(i => i.id)])] : old.filter(id => !group.items.some(i => i.id === id)))} /><h3 className="shell-label text-muted-foreground">{group.label}</h3></div>
        <ul className="divide-y divide-border">{group.items.map(item => <li key={item.id} className={`flex items-start gap-3 px-3 py-3 ${item.read_at ? "" : "bg-accent/30"}`}>
          <Checkbox className="mt-1" aria-label="Select notification" checked={selected.includes(item.id)} onCheckedChange={checked => setSelected(old => checked ? [...old, item.id] : old.filter(id => id !== item.id))} />
          <button type="button" className="flex min-w-0 flex-1 items-start gap-3 text-left" onClick={() => open(item)}>
            <PersonAvatar name={item.actor?.name ?? "Rover"} url={item.actor?.avatarUrl} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm"><span className={item.read_at ? "" : "font-semibold"}>{item.kind === "task_due" ? KIND_VERBS.task_due : `${item.actor?.name ?? "Someone"} ${KIND_VERBS[item.kind]}`}</span> <span className="text-muted-foreground">· {item.title}</span></span>
              {item.preview && <span className="mt-0.5 line-clamp-2 block break-words text-sm text-muted-foreground">{item.preview}</span>}
              <time className="mt-1 block text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString(undefined, { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
            </span>
            {!item.read_at && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
          </button>
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Archive notification" title="Archive" onClick={() => void run(() => archiveNotifications({ data: { ids: [item.id] } }))}><Archive /></Button>
        </li>)}</ul>
      </section>)}
      {inbox.hasNextPage && <Button variant="ghost" className="mt-2 w-full" disabled={inbox.isFetchingNextPage} onClick={() => inbox.fetchNextPage()}>Load older</Button>}
    </div>
    <NotificationSettingsSheet open={settings} onOpenChange={setSettings} />
  </div>;
}

function NotificationSettingsSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const query = useQuery({ queryKey: ["notification-settings"], queryFn: () => getNotificationSettings(), enabled: open });
  const [muted, setMuted] = useState<NotificationKind[]>([]);
  const [quiet, setQuiet] = useState(false);
  const [start, setStart] = useState("22:00");
  const [end, setEnd] = useState("08:00");
  const [digest, setDigest] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const s = query.data; if (!s) return;
    setMuted(s.mutedKinds as NotificationKind[]); setQuiet(s.quietStart != null);
    if (s.quietStart != null) setStart(minutesToTime(s.quietStart));
    if (s.quietEnd != null) setEnd(minutesToTime(s.quietEnd));
    setDigest(s.emailDigest);
  }, [query.data]);
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent className="app-theme w-full overflow-y-auto sm:max-w-md">
      <SheetHeader><SheetTitle>Notification settings</SheetTitle><SheetDescription>Choose what reaches your inbox. Channel levels (all / mentions / none) still apply per channel.</SheetDescription></SheetHeader>
      {query.isPending ? <p className="mt-6 text-sm text-muted-foreground">Loading…</p> : <form className="mt-6 space-y-6" onSubmit={async e => {
        e.preventDefault(); setBusy(true);
        try {
          await saveNotificationSettings({ data: { mutedKinds: muted, quietStart: quiet ? timeToMinutes(start) : null, quietEnd: quiet ? timeToMinutes(end) : null, emailDigest: digest } });
          await query.refetch(); toast.success("Notification settings saved"); onOpenChange(false);
        } catch (err) { toast.error(err instanceof Error ? err.message : "Could not save."); } finally { setBusy(false); }
      }}>
        <fieldset className="space-y-3"><legend className="mb-1 text-sm font-medium">Notify me about</legend>
          {NOTIFICATION_KINDS.map(kind => <div key={kind} className="flex items-center justify-between gap-3"><Label htmlFor={`kind-${kind}`} className="font-normal">{KIND_LABELS[kind]}</Label><Switch id={`kind-${kind}`} checked={!muted.includes(kind)} onCheckedChange={on => setMuted(old => on ? old.filter(k => k !== kind) : [...old, kind])} /></div>)}
        </fieldset>
        <fieldset className="space-y-3"><legend className="mb-1 text-sm font-medium">Quiet hours</legend>
          <div className="flex items-center justify-between gap-3"><Label htmlFor="quiet-on" className="font-normal">Pause live alerts</Label><Switch id="quiet-on" checked={quiet} onCheckedChange={setQuiet} /></div>
          {quiet && <div className="flex items-center gap-2"><Input aria-label="Quiet hours start" type="time" value={start} onChange={e => setStart(e.target.value)} required /><span className="text-sm text-muted-foreground">to</span><Input aria-label="Quiet hours end" type="time" value={end} onChange={e => setEnd(e.target.value)} required /></div>}
          <p className="text-xs text-muted-foreground">Uses the timezone in your profile. Items still land in your inbox; only the live alert waits.</p>
        </fieldset>
        <div className="flex items-center justify-between gap-3"><div><Label htmlFor="digest" className="font-normal">Email digest</Label><p className="text-xs text-muted-foreground">Saved for later. Rover does not send email digests yet.</p></div><Switch id="digest" checked={digest} onCheckedChange={setDigest} /></div>
        <Button disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
      </form>}
      <div className="px-4 pb-6"><DailyBriefControl /></div>
    </SheetContent>
  </Sheet>;
}
