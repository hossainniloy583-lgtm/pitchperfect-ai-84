import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Switch } from "./ui/switch";
import { Badge } from "./ui/badge";
import { getCustomAgents, saveCustomAgent, setCustomAgentEnabled } from "@/lib/custom-agents.functions";

type CA = Awaited<ReturnType<typeof getCustomAgents>>;

export function CustomAgentsPanel() {
  const load = useServerFn(getCustomAgents);
  const { data, error, isLoading } = useQuery({ queryKey: ["custom-agents"], queryFn: () => load() });
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["custom-agents"] });

  if (error) return <p role="alert" className="text-destructive">{error.message}</p>;
  if (isLoading || !data) return <div className="h-32 animate-pulse rounded-2xl bg-muted" />;

  return (
    <section className="surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Custom agents <span className="text-muted-foreground">{data.agents.length}/{data.limit}</span></h2>
          <p className="mt-1 text-sm text-muted-foreground">Your own specialists. A custom agent inherits its base agent's permissions exactly and can only narrow them.</p>
        </div>
        <Button disabled={data.agents.length >= data.limit} onClick={() => setCreating(true)}><Plus className="mr-1 size-4" />Create agent</Button>
      </div>
      {data.limit === 0 && <p className="mt-3 text-sm text-warning">Custom agents are available on Starter and above.</p>}
      <div className="mt-4 divide-y divide-border">
        {!data.agents.length && <p className="py-4 text-sm text-muted-foreground">No custom agents yet.</p>}
        {data.agents.map((a) => <CustomRow key={a.id} agent={a} onRefresh={refresh} />)}
      </div>
      {creating && <CreateForm data={data} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); refresh(); }} />}
    </section>
  );
}

function CustomRow({ agent: a, onRefresh }: { agent: CA["agents"][number]; onRefresh: () => Promise<unknown> }) {
  const toggle = useServerFn(setCustomAgentEnabled);
  async function run(fn: () => Promise<unknown>) { try { await fn(); await onRefresh(); } catch (e) { toast.error((e as Error).message); } }
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <div className="mini-rover grid size-9 place-items-center rounded-lg" style={{ background: `color-mix(in oklab, ${a.color} 12%, var(--card))`, color: a.color }}>
        {a.avatar_path ? <img src={`${import.meta.env["VITE_SUPABASE_URL"]}/storage/v1/object/public/agent-avatars/${a.avatar_path}`} alt={a.name} className="size-9 rounded-lg object-cover" /> : <Bot className="size-5" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{a.name} {!a.enabled && <Badge variant="secondary">Off</Badge>}</p>
        <p className="text-xs text-muted-foreground">{a.role} · based on {a.base_agent} · @{a.slug}</p>
        {a.job && <p className="mt-1 truncate text-xs text-muted-foreground" title={a.job}>{a.job}</p>}
      </div>
      <label className="flex items-center gap-2 text-sm">On <Switch aria-label={`Turn ${a.name} on or off`} checked={a.enabled} onCheckedChange={(v) => run(() => toggle({ data: { id: a.id, enabled: v } }))} /></label>
    </div>
  );
}

function CreateForm({ data, onClose, onSaved }: { data: CA; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [job, setJob] = useState("");
  const [base, setBase] = useState<string>("researcher");
  const [color, setColor] = useState<string>(data.colors[0]?.value ?? "var(--agent-scout)");
  const [tools, setTools] = useState<string[]>(["ai"]);
  const [busy, setBusy] = useState(false);
  const save = useServerFn(saveCustomAgent);
  const baseTools = (data.basePolicies as Record<string, { tools: string[]; artifacts: string[] }>)[base]?.tools ?? [];

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      await save({ data: { name, role, job, base_agent: base, color, tools: tools.filter((t) => baseTools.includes(t)) } });
      toast.success("Agent created");
      onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="mt-4 rounded-xl border border-border p-4" aria-label="Create custom agent">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input aria-label="Agent name" placeholder="Name (e.g. Nurture Pro)" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Role line" placeholder="Role line (e.g. Writes nurture sequences)" maxLength={80} value={role} onChange={(e) => setRole(e.target.value)} />
      </div>
      <Textarea aria-label="Job description" placeholder="Job description — guidance only; it cannot change rules, tools or approvals." maxLength={600} value={job} onChange={(e) => setJob(e.target.value)} className="mt-3 min-h-20" />
      <div className="mt-3 flex flex-wrap gap-4">
        <label className="text-sm">Base type
          <select aria-label="Base type" className="ml-2 rounded-md border border-border bg-card p-2 text-sm" value={base} onChange={(e) => { setBase(e.target.value); setTools(["ai"]); }}>
            {data.bases.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <fieldset className="flex items-center gap-2 text-sm">
          <legend className="sr-only">Color</legend>
          {data.colors.map((c) => (
            <button key={c.id} type="button" aria-label={`Color ${c.id}`} aria-pressed={color === c.value} onClick={() => setColor(c.value)} className="size-6 rounded-full border-2" style={{ background: c.value, borderColor: color === c.value ? "var(--primary)" : "transparent" }} />
          ))}
        </fieldset>
      </div>
      <fieldset className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <legend className="text-xs text-muted-foreground">Tools (can only narrow the base agent's set)</legend>
        {baseTools.map((t) => (
          <label key={t} className="flex items-center gap-1.5">
            <input type="checkbox" checked={tools.includes(t)} onChange={(e) => setTools(e.target.checked ? [...tools, t] : tools.filter((x) => x !== t))} />
            {t.replaceAll("_", " ")}
          </label>
        ))}
      </fieldset>
      <div className="mt-4 flex gap-2">
        <Button disabled={busy || !name.trim() || !role.trim()} onClick={submit}>Create agent</Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
