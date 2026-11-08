import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Mail, Upload, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PersonAvatar } from "@/components/person-avatar";
import { useWorkspacePeople } from "@/hooks/use-workspace-people";
import { AVATAR_LIMITS, AVATAR_TYPES, localTime, safeTimeZone } from "@/lib/inbox";
import { getMyProfile, removeAvatar, saveMyProfile, uploadAvatar } from "@/lib/profiles.functions";

const EXPIRY = [
  { id: "never", label: "Don't clear" },
  { id: "1h", label: "In 1 hour" },
  { id: "4h", label: "In 4 hours" },
  { id: "today", label: "End of today" },
  { id: "week", label: "In 7 days" },
] as const;
function expiryFor(choice: (typeof EXPIRY)[number]["id"]) {
  const now = new Date();
  if (choice === "1h") return new Date(now.getTime() + 3600_000).toISOString();
  if (choice === "4h") return new Date(now.getTime() + 4 * 3600_000).toISOString();
  if (choice === "today") { const end = new Date(now); end.setHours(23, 59, 0, 0); return end.toISOString(); }
  if (choice === "week") return new Date(now.getTime() + 7 * 86400_000).toISOString();
  return null;
}
function zones() {
  try { return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["UTC"]; } catch { return ["UTC"]; }
}

/** Own profile: editable. Anyone else: name, avatar, title, local time and status (email only for non-guest viewers). */
export function WorkspaceProfileSheet({ orgId, personId, onClose }: { orgId: string; personId: string | null; onClose: () => void }) {
  const { byId } = useWorkspacePeople(orgId);
  const person = personId ? byId.get(personId) : undefined;
  const isSelf = Boolean(person?.is_self);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  return <Sheet open={Boolean(personId)} onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent className="app-theme w-full overflow-y-auto sm:max-w-md">
      <SheetHeader><SheetTitle>{isSelf ? "Your profile" : "Profile"}</SheetTitle><SheetDescription>{isSelf ? "Teammates see your name, photo, title, local time and status." : "Workspace member"}</SheetDescription></SheetHeader>
      {!person ? <p className="mt-6 text-sm text-muted-foreground">Profile unavailable.</p>
        : isSelf ? <OwnProfile orgId={orgId} onDone={onClose} />
        : <div className="mt-6 space-y-5">
          <div className="flex items-center gap-4"><PersonAvatar name={person.name} url={person.avatarUrl} size="lg" /><div className="min-w-0"><p className="break-words text-lg font-semibold">{person.name}</p>{person.title && <p className="text-sm text-muted-foreground">{person.title}</p>}<p className="mt-1 text-xs capitalize text-muted-foreground">{person.role}</p></div></div>
          {person.status && <p className="rounded-md border border-border px-3 py-2 text-sm">{person.status.emoji} {person.status.text}</p>}
          {person.timezone ? <p className="flex items-center gap-2 text-sm"><Clock className="size-4 text-muted-foreground" />{localTime(person.timezone, now)} local time <span className="text-xs text-muted-foreground">({person.timezone})</span></p> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Clock className="size-4" />Timezone not set</p>}
          {person.email && <p className="flex items-center gap-2 break-all text-sm"><Mail className="size-4 shrink-0 text-muted-foreground" />{person.email}</p>}
        </div>}
    </SheetContent>
  </Sheet>;
}

function OwnProfile({ orgId, onDone }: { orgId: string; onDone: () => void }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["my-profile"], queryFn: () => getMyProfile() });
  const zoneList = useMemo(zones, []);
  const browserZone = safeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [form, setForm] = useState({ displayName: "", title: "", timezone: browserZone, statusEmoji: "", statusText: "" });
  const [expiry, setExpiry] = useState<(typeof EXPIRY)[number]["id"] | "keep">("never");
  const currentExpiry = me.data?.profile?.status_expires_at && Date.parse(me.data.profile.status_expires_at) > Date.now() ? me.data.profile.status_expires_at : null;
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const p = me.data?.profile;
    if (!me.data) return;
    setForm({ displayName: p?.display_name ?? "", title: p?.title ?? "", timezone: p?.timezone ?? browserZone, statusEmoji: p?.status_emoji ?? "", statusText: p?.status_text ?? "" });
    setExpiry(p?.status_expires_at && Date.parse(p.status_expires_at) > Date.now() ? "keep" : "never");
  }, [me.data, browserZone]);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["chat-channels"] });
    void client.invalidateQueries({ queryKey: ["work-people"] });
    return Promise.all([client.invalidateQueries({ queryKey: ["my-profile"] }), client.invalidateQueries({ queryKey: ["workspace-people"] })]);
  };
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); await refresh(); toast.success(ok); return true; } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save."); return false; } finally { setBusy(false); }
  }
  async function pick(f: File | undefined) {
    if (!f) return;
    if (!(AVATAR_TYPES as readonly string[]).includes(f.type)) { toast.error("Use a PNG, JPEG, WebP or GIF image."); return; }
    if (f.size > AVATAR_LIMITS.maxBytes) { toast.error("Avatar must be 2 MB or smaller."); return; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    let binary = ""; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await run(() => uploadAvatar({ data: { mime: f.type as (typeof AVATAR_TYPES)[number], dataBase64: btoa(binary) } }), "Photo updated");
    if (file.current) file.current.value = "";
  }
  if (me.isPending) return <p className="mt-6 text-sm text-muted-foreground">Loading profile…</p>;
  if (me.error) return <p role="alert" className="mt-6 text-sm text-destructive">{me.error.message}</p>;
  const name = form.displayName || "You";
  return <form className="mt-6 space-y-5" onSubmit={async e => {
    e.preventDefault();
    const hasStatus = Boolean(form.statusEmoji.trim() || form.statusText.trim());
    const saved = await run(() => saveMyProfile({ data: { ...form, statusExpiresAt: hasStatus ? (expiry === "keep" ? currentExpiry : expiryFor(expiry)) : null } }), "Profile saved");
    if (saved) onDone();
  }}>
    <div className="flex items-center gap-4">
      <PersonAvatar name={name} url={me.data?.avatarUrl} size="lg" />
      <div className="flex flex-wrap gap-2">
        <input ref={file} type="file" accept={AVATAR_TYPES.join(",")} className="sr-only" aria-label="Upload profile photo" onChange={e => void pick(e.target.files?.[0])} />
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}><Upload />Upload photo</Button>
        {me.data?.avatarUrl && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => removeAvatar(), "Photo removed")}><Trash2 />Remove</Button>}
        <p className="w-full text-xs text-muted-foreground">PNG, JPEG, WebP or GIF, up to 2 MB.</p>
      </div>
    </div>
    <div className="space-y-2"><Label htmlFor="profile-name">Display name</Label><Input id="profile-name" value={form.displayName} maxLength={80} onChange={e => setForm({ ...form, displayName: e.target.value })} placeholder="How teammates see you" /></div>
    <div className="space-y-2"><Label htmlFor="profile-title">Title</Label><Input id="profile-title" value={form.title} maxLength={80} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Account manager" /></div>
    <div className="space-y-2"><Label htmlFor="profile-tz">Timezone</Label><Input id="profile-tz" list="profile-tz-list" value={form.timezone} maxLength={64} onChange={e => setForm({ ...form, timezone: e.target.value })} /><datalist id="profile-tz-list">{zoneList.map(z => <option key={z} value={z} />)}</datalist><p className="text-xs text-muted-foreground">Your local time now: {localTime(form.timezone)}</p></div>
    <fieldset className="space-y-2"><legend className="text-sm font-medium">Status</legend>
      <div className="flex gap-2"><Input aria-label="Status emoji" className="w-16 text-center" value={form.statusEmoji} maxLength={16} placeholder="🙂" onChange={e => setForm({ ...form, statusEmoji: e.target.value })} /><Input aria-label="Status text" value={form.statusText} maxLength={100} placeholder="What's your status?" onChange={e => setForm({ ...form, statusText: e.target.value })} /></div>
      <Label htmlFor="profile-expiry" className="text-xs text-muted-foreground">Clear status</Label>
      <select id="profile-expiry" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={expiry} onChange={e => setExpiry(e.target.value as typeof expiry)}>{currentExpiry && <option value="keep">Keep (clears {new Date(currentExpiry).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })})</option>}{EXPIRY.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      {(form.statusEmoji || form.statusText) && <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => setForm({ ...form, statusEmoji: "", statusText: "" })}>Clear status now</Button>}
    </fieldset>
    <Button disabled={busy}>{busy ? "Saving…" : "Save profile"}</Button>
  </form>;
}
