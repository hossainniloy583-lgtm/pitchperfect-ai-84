import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { SPECIALISTS, useAgentIdentities, type AgentId } from "@/lib/agents/registry";
import { resetAgentIdentity, saveAgentIdentity } from "@/lib/brain.functions";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "Team — Rover" },
      { name: "description", content: "Agent Studio: rename your Rover agents and set their profile photos." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Team — Rover" },
      { property: "og:description", content: "Customize your Rover agent team." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TeamPage,
});

const JOBS: Record<AgentId, string> = {
  lead: "Plans the mission, routes work, resolves blockers and assembles the final work pack.",
  scout: "Finds the right decision-maker and contact, with sources. Never guesses emails.",
  researcher: "Researches the company and separates observed, inferred and unknown findings.",
  strategist: "Decides fit against your approved services and recommends an offer.",
  writer: "Drafts outreach and follow-ups in your voice, tied to evidence.",
  manager: "Keeps follow-ups, meeting prep, proposals and won-deal handoff on track.",
  verifier: "Audits every claim and sends issues back for up to two repair rounds.",
};
const ALLOWED = ["image/png", "image/jpeg", "image/webp"];

function TeamPage() {
  const resolve = useAgentIdentities();
  const ids: AgentId[] = ["lead", ...SPECIALISTS];
  return (
    <AppShell title="Rover Teams" subtitle="Your agents — names and photos are cosmetic; their jobs and permissions stay the same">
      <div className="grid gap-4 md:grid-cols-2">
        {ids.map((id) => <AgentCard key={id} id={id} agent={resolve(id)} />)}
      </div>
    </AppShell>
  );
}

function AgentCard({ id, agent }: { id: AgentId; agent: ReturnType<ReturnType<typeof useAgentIdentities>> }) {
  const qc = useQueryClient();
  const [name, setName] = useState(agent.name === agent.defaultName ? "" : agent.name);
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["agent-identities"] });

  async function save(extra: { avatar_path?: string | null; enabled?: boolean } = {}) {
    setBusy(true);
    try {
      await saveAgentIdentity({ data: { agent_id: id, display_name: name || null, role_label: role || null, enabled: extra.enabled ?? agent.enabled, ...("avatar_path" in extra ? { avatar_path: extra.avatar_path } : {}) } });
      await refresh(); toast.success("Saved");
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function upload(file: File) {
    if (!ALLOWED.includes(file.type)) { toast.error("Use a PNG, JPEG or WebP image."); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error("Image must be under 2 MB."); return; }
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const path = `${u.user.id}/${id}-${Date.now()}.${file.type.split("/")[1]}`;
    const { error } = await supabase.storage.from("agent-avatars").upload(path, file, { contentType: file.type, upsert: true });
    if (error) { toast.error("Upload failed."); return; }
    await save({ avatar_path: path });
  }

  return (
    <div className="surface p-5" style={{ borderTop: `3px solid ${agent.color}` }}>
      <div className="flex items-start gap-4">
        {agent.avatarUrl
          ? <img src={agent.avatarUrl} alt={agent.name} className="size-14 rounded-full object-cover" />
          : <div className="grid size-14 place-items-center rounded-full bg-muted text-lg font-semibold">{agent.initials}</div>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{agent.name}</h2>
            {agent.overridden && <Badge variant="outline">Override</Badge>}
            {!agent.enabled && <Badge variant="secondary">Off</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">{agent.role}</p>
          <p className="mt-2 text-sm">{JOBS[id]}</p>
          <p className="mt-1 text-xs text-muted-foreground">Default name: {agent.defaultName} · ID: {id}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Input aria-label="Display name" placeholder={agent.defaultName} value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Role label" placeholder="Role label (optional)" value={role} onChange={(e) => setRole(e.target.value)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={() => save()}>Save</Button>
        <label className="inline-flex cursor-pointer items-center rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted">
          Upload photo
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        {agent.avatarUrl && <Button size="sm" variant="ghost" disabled={busy} onClick={() => save({ avatar_path: null })}>Remove photo</Button>}
        {agent.overridden && <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { await resetAgentIdentity({ data: { agent_id: id } }); setName(""); setRole(""); refresh(); }}>Reset to default</Button>}
        {id !== "lead" && id !== "verifier" && (
          <label className="ml-auto flex items-center gap-2 text-sm">On <Switch checked={agent.enabled} onCheckedChange={(v) => save({ enabled: v })} /></label>
        )}
      </div>
    </div>
  );
}
