import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Send } from "lucide-react";
import { toast } from "sonner";
import { connectOrgTelegram, getOrgTelegram, updateOrgTelegram } from "@/lib/org-telegram.functions";
import { ORG_TELEGRAM_LABELS, type OrgTelegramKind } from "@/lib/org-telegram";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import { Badge } from "./ui/badge";

export function OrgTelegramPanel({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["org-telegram", orgId], queryFn: () => getOrgTelegram({ data: { orgId } }), enabled: Boolean(orgId) });
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); await queryClient.invalidateQueries({ queryKey: ["org-telegram", orgId] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Telegram action failed"); }
    finally { setBusy(false); }
  };
  const link = data?.link;
  const notifications = (link?.notifications ?? {}) as Record<string, boolean>;
  return <section className="surface space-y-4 p-5 sm:p-6" aria-label="Organization Telegram alerts">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><Send className="size-5 text-primary" /><div><h2 className="font-semibold">Telegram alerts</h2><p className="text-sm text-muted-foreground">Body-free organization alerts for owners and admins. Personal alerts remain available in Team → Channels.</p></div></div><Badge variant={link ? "default" : "secondary"}>{link ? "Connected" : "Not connected"}</Badge></div>
    {!data?.configured && <p className="text-sm font-medium" data-testid="telegram-not-configured">Telegram: not configured</p>}
    {link ? <>
      <p className="text-xs text-muted-foreground">Private organization chat{link.username ? ` · @${link.username}` : ""}. Chat identifiers are never exposed to browser reads.</p>
      <div className="divide-y divide-border">{(data?.kinds ?? []).map(kind => <label key={kind} className="flex items-center justify-between gap-4 py-3 text-sm">{ORG_TELEGRAM_LABELS[kind as OrgTelegramKind]}<Switch aria-label={`Telegram ${ORG_TELEGRAM_LABELS[kind as OrgTelegramKind]}`} checked={notifications[kind] ?? true} disabled={busy} onCheckedChange={value => run(async () => { await updateOrgTelegram({ data: { orgId, notifications: { [kind]: value } } }); })} /></label>)}</div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy || !data?.configured} onClick={() => run(async () => { await updateOrgTelegram({ data: { orgId, test: true } }); })}>Send test alert</Button><Button variant="outline" disabled={busy} onClick={() => run(async () => { await updateOrgTelegram({ data: { orgId, disconnect: true } }); })}>Disconnect</Button></div>
    </> : <Button disabled={busy || !data?.configured} onClick={() => run(async () => { const created = await connectOrgTelegram({ data: { orgId } }); setLinkUrl(created.url); })}>Connect organization Telegram</Button>}
    {linkUrl && <a className="inline-flex items-center gap-2 break-all text-sm text-primary underline" href={linkUrl} target="_blank" rel="noreferrer">Open one-time Telegram link <ExternalLink className="size-4 shrink-0" /></a>}
  </section>;
}
