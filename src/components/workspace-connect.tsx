import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, ExternalLink, Send, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cardHeadline, formatDealValue, SHARE_DAILY_CAP, SHARE_EVENT_LABELS, SHARE_EVENTS, type LinkPreview, type PipelineCard, type ShareEvent } from "@/lib/connect";
import { getConnectSettings, getDailyBrief, saveShareSettings, sendBriefNow, setDailyBrief, setOrgLinkPreviews, turnOffSharing } from "@/lib/connect.functions";

/** System-authored pipeline / Court card. The Pipeline link only opens for the prospect's owner. */
export function UpdateCard({ card, userId }: { card: PipelineCard; userId: string }) {
  const owner = card.owner_id === userId;
  return <div className="mt-1 max-w-md rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
    <p className="truncate font-semibold" title={card.company}>{card.company}</p>
    <p className="text-muted-foreground">{cardHeadline(card)}{card.event !== "stage_changed" && card.stage ? ` · Stage: ${card.stage}` : ""}</p>
    {card.deal_value != null && <p className="font-mono text-xs">{formatDealValue(card.deal_value, card.currency ?? "USD")}</p>}
    {owner && card.prospect_id
      ? <Link to="/pipeline" search={{ prospect: card.prospect_id }} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Open in Pipeline <ArrowUpRight className="size-3" /></Link>
      : <p className="mt-1.5 text-xs text-muted-foreground">Shared by its owner. Only they can open it in Pipeline.</p>}
  </div>;
}

export function PipelineUpdatesAuthor() {
  return <span className="inline-flex items-center gap-2 text-sm font-semibold"><span aria-hidden="true" className="inline-flex size-5 items-center justify-center rounded-md bg-secondary text-secondary-foreground"><Share2 className="size-3" /></span>Pipeline updates<span className="inline-flex h-4 items-center rounded-full bg-secondary px-1.5 text-[10px] font-medium text-secondary-foreground">System</span></span>;
}

/** Server-fetched previews, rendered as plain text; the image is shown only when it is https. */
export function LinkPreviewList({ previews, canRemove, onRemove }: { previews: LinkPreview[]; canRemove: boolean; onRemove: () => void }) {
  if (!previews.length) return null;
  return <div className="mt-2 space-y-2">
    {previews.map(p => <div key={p.url} className="relative flex max-w-lg gap-3 overflow-hidden rounded-lg border border-border border-l-4 border-l-primary/50 bg-background p-3">
      <div className="min-w-0 flex-1">
        {p.site_name && <p className="truncate text-xs text-muted-foreground">{p.site_name}</p>}
        <a href={p.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="line-clamp-2 text-sm font-semibold text-primary hover:underline">{p.title ?? p.url}<ExternalLink className="ml-1 inline size-3" aria-hidden="true" /></a>
        {p.description && <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{p.description}</p>}
      </div>
      {p.image_url && /^https:\/\//i.test(p.image_url) && <img src={p.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-16 shrink-0 rounded-md object-cover sm:size-20" onError={e => { e.currentTarget.style.display = "none"; }} />}
      {canRemove && <Button type="button" variant="ghost" size="icon" className="absolute top-1 right-1 size-6" aria-label="Remove preview" title="Remove preview" onClick={onRemove}><X className="size-3" /></Button>}
    </div>)}
  </div>;
}

/** Notification-settings switch for the personal brief, plus a manual "send today's brief". */
export function DailyBriefControl({ orgId }: { orgId?: string } = {}) {
  const client = useQueryClient();
  const brief = useQuery({ queryKey: ["daily-brief-setting"], queryFn: () => getDailyBrief() });
  const [busy, setBusy] = useState(false);
  async function toggle(enabled: boolean) {
    setBusy(true);
    try { await setDailyBrief({ data: { enabled } }); await client.invalidateQueries({ queryKey: ["daily-brief-setting"] }); await client.invalidateQueries({ queryKey: ["connect-settings"] }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  async function send() {
    setBusy(true);
    try {
      const r = await sendBriefNow({ data: orgId ? { orgId } : {} });
      const messages: Record<string, string> = { sent: "Today's brief is in your Rover DM.", already_sent: "Today's brief was already sent. Check your Rover DM.", off: "Turn the daily brief on first.", no_org: "Briefs need an organization where you're not a guest.", paused: "Your agents are paused, so Rover didn't send a brief." };
      toast[r.state === "sent" || r.state === "already_sent" ? "success" : "info"](messages[r.state] ?? "Done.");
      await client.invalidateQueries({ queryKey: ["chat-channels"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not send the brief."); } finally { setBusy(false); }
  }
  const enabled = brief.data?.enabled ?? true;
  return <div className="space-y-3 rounded-lg border border-border p-4">
    <div className="flex items-center justify-between gap-3"><div><Label htmlFor="daily-brief" className="font-normal">Daily brief from Rover</Label><p className="text-xs text-muted-foreground">A private DM each morning (8:00 in your profile timezone) with your tasks due and overdue, unread mentions, pipeline next steps and pending approvals. Only your own data.</p></div><Switch id="daily-brief" checked={enabled} disabled={busy || brief.isPending} onCheckedChange={toggle} /></div>
    <Button type="button" variant="outline" size="sm" disabled={busy || !enabled} onClick={send}><Send className="size-3.5" />Send today's brief now</Button>
  </div>;
}

/** Workspace settings: per-person update sharing, the org link-preview switch, and the brief. */
export function WorkspaceSettings({ orgId, onBack }: { orgId: string; onBack: () => void }) {
  const client = useQueryClient();
  const settings = useQuery({ queryKey: ["connect-settings", orgId], queryFn: () => getConnectSettings({ data: { orgId } }) });
  const [channelId, setChannelId] = useState("");
  const [events, setEvents] = useState<ShareEvent[]>(["stage_changed", "deal_won", "deal_lost"]);
  const [dealValue, setDealValue] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = settings.data;
  const sharingHere = Boolean(s?.share?.enabled && s.share.org_id === orgId);
  useEffect(() => {
    if (!s) return;
    if (s.share && s.share.org_id === orgId) { setChannelId(s.share.channel_id); setEvents(s.share.events.filter((e): e is ShareEvent => (SHARE_EVENTS as readonly string[]).includes(e))); setDealValue(s.share.include_deal_value); }
    else setChannelId(c => c || s.channels[0]?.id || "");
  }, [s, orgId]);
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); await client.invalidateQueries({ queryKey: ["connect-settings"] }); toast.success(ok); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  const otherOrg = Boolean(s?.share?.enabled && s.share.org_id !== orgId);
  return <div className="mx-auto max-w-2xl space-y-6">
    <Button variant="outline" onClick={onBack}><ArrowLeft />Back to chat</Button>
    <h2 className="text-xl font-semibold">Workspace settings</h2>
    {settings.isPending && <p className="text-sm text-muted-foreground">Loading settings…</p>}
    {settings.error && <p role="alert" className="text-destructive">{settings.error.message}</p>}
    {s && <>
      <section aria-labelledby="share-heading" className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div><h3 id="share-heading" className="font-semibold">Share my updates to a channel</h3>
          <p className="mt-1 text-sm text-muted-foreground">Your prospects and deals stay yours. When this is on, a short card (company name, the event and the new stage) is posted by the system into one channel. It never includes emails, contact details, notes or analyses. Channels with guests and DMs can't be used. Up to {SHARE_DAILY_CAP} cards a day.</p></div>
        {s.role === "guest" ? <p className="text-sm text-muted-foreground">Guests can't share updates.</p> : <>
          {otherOrg && <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">You're currently sharing into another organization. Saving here moves sharing to this one.</p>}
          {!s.channels.length ? <p className="text-sm text-muted-foreground">Join a public or private channel without guests to share updates.</p> : <>
            <div><Label htmlFor="share-channel">Channel</Label>
              <Select value={channelId} onValueChange={setChannelId}><SelectTrigger id="share-channel" className="mt-2"><SelectValue placeholder="Choose a channel" /></SelectTrigger><SelectContent className="app-theme">{s.channels.map(c => <SelectItem key={c.id} value={c.id}>#{c.name}{c.kind === "private" ? " (private)" : ""}</SelectItem>)}</SelectContent></Select></div>
            <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">Share these events</legend>
              {SHARE_EVENTS.map(e => <div key={e} className="flex items-center gap-2"><Checkbox id={`share-${e}`} checked={events.includes(e)} onCheckedChange={on => setEvents(old => on ? [...new Set([...old, e])] : old.filter(x => x !== e))} /><Label htmlFor={`share-${e}`} className="font-normal">{SHARE_EVENT_LABELS[e]}</Label></div>)}
            </fieldset>
            <div className="flex items-center gap-2"><Checkbox id="share-value" checked={dealValue} onCheckedChange={on => setDealValue(on === true)} /><Label htmlFor="share-value" className="font-normal">Include deal value on won/lost cards</Label></div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !channelId || !events.length} onClick={() => run(() => saveShareSettings({ data: { channelId, events, includeDealValue: dealValue } }), "Sharing is on.")}>{sharingHere ? "Save sharing" : "Turn on sharing"}</Button>
              {s.share?.enabled && <Button variant="outline" disabled={busy} onClick={() => run(() => turnOffSharing(), "Sharing is off.")}>Turn off sharing</Button>}
            </div>
            <p className="text-xs text-muted-foreground" role="status">{s.share?.enabled ? sharingHere ? `On · #${s.channels.find(c => c.id === s.share?.channel_id)?.name ?? "channel unavailable"}` : "On in another organization" : "Off"}</p>
          </>}
        </>}
      </section>
      <section aria-labelledby="preview-heading" className="space-y-3 rounded-lg border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-3"><div><h3 id="preview-heading" className="font-semibold">Link previews</h3><p className="mt-1 text-sm text-muted-foreground">Show a title, description and image for the first two links in a message. Rover fetches them on its servers and only from public websites. {["owner", "admin"].includes(s.role) ? "" : "Only owners and admins can change this."}</p></div>
          <Switch aria-label="Link previews" checked={s.linkPreviews} disabled={busy || !["owner", "admin"].includes(s.role)} onCheckedChange={on => run(() => setOrgLinkPreviews({ data: { orgId, enabled: on } }), on ? "Link previews are on." : "Link previews are off.")} /></div>
      </section>
      <section aria-labelledby="brief-heading" className="space-y-3"><h3 id="brief-heading" className="font-semibold">Daily brief</h3><DailyBriefControl orgId={orgId} /></section>
    </>}
  </div>;
}
