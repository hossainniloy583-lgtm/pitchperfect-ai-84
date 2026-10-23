import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Archive, History, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Badge } from "./ui/badge";
import { useAgentIdentities } from "@/lib/agents/registry";
import { PLAYBOOK_TEMPLATES, stepAgents, validatePlaybook, type PlaybookStep } from "@/lib/agents/playbooks";
import type { CustomAgentLike } from "@/lib/agents/custom";
import type { Tool } from "@/lib/agents/policy";
import { archivePlaybook, getPlaybooks, restorePlaybookVersion, savePlaybook } from "@/lib/playbooks.functions";

type PB = Awaited<ReturnType<typeof getPlaybooks>>;

export function PlaybooksPanel({ customAgents, missions }: { customAgents: { slug: string; base_agent: string; name: string; role: string; tools: unknown; enabled: boolean }[]; missions: { id: string; title: string; status: string; plan: unknown }[] }) {
  const load = useServerFn(getPlaybooks);
  const { data, error, isLoading } = useQuery({ queryKey: ["playbooks"], queryFn: () => load() });
  const qc = useQueryClient();
  const [editing, setEditing] = useState<EditorState | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["playbooks"] });
  const customs: CustomAgentLike[] = customAgents.map((c) => ({ slug: c.slug, base_agent: c.base_agent as CustomAgentLike["base_agent"], name: c.name, role: c.role, tools: (c.tools as Tool[]) ?? [], enabled: c.enabled }));
  const agents = stepAgents(customs);
  const completed = missions.filter((m) => m.status === "completed" && (m.plan as { steps?: unknown[] } | null)?.steps?.length);

  if (error) return <p role="alert" className="text-destructive">{error.message}</p>;
  if (isLoading || !data) return <div className="h-52 animate-pulse rounded-2xl bg-muted" />;
  const active = data.playbooks.filter((p) => !p.archived);
  const archived = data.playbooks.filter((p) => p.archived);

  return (
    <div className="space-y-6">
      <section className="surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Playbooks <span className="text-muted-foreground">{active.length}/{data.limit} active</span></h2>
            <p className="mt-1 text-sm text-muted-foreground">Reusable mission plans your team can run again. Approval rules stay unchanged.</p>
          </div>
          <Button disabled={active.length >= data.limit} onClick={() => setEditing({ name: "", description: "", steps: [{ agent_id: "researcher", instruction: "" }] })}><Plus className="mr-1 size-4" />New playbook</Button>
        </div>
        {data.limit === 0 && <p className="mt-3 text-sm text-warning">Playbooks are available on Starter and above.</p>}
        <div className="mt-4 divide-y divide-border">
          {!active.length && <p className="py-4 text-sm text-muted-foreground">No playbooks yet. Save one from a completed mission or copy a template.</p>}
          {active.map((p) => <PlaybookRow key={p.id} pb={p} agents={agents} versions={data.versions.filter((v) => v.playbook_id === p.id)} onEdit={() => setEditing({ id: p.id, name: p.name, description: p.description, steps: (p.steps as PlaybookStep[]) })} onRefresh={refresh} />)}
        </div>
        {archived.length > 0 && <details className="mt-4"><summary className="cursor-pointer text-sm text-muted-foreground">Archived ({archived.length})</summary><div className="mt-2 divide-y divide-border">{archived.map((p) => <PlaybookRow key={p.id} pb={p} agents={agents} versions={data.versions.filter((v) => v.playbook_id === p.id)} onEdit={() => setEditing({ id: p.id, name: p.name, description: p.description, steps: (p.steps as PlaybookStep[]) })} onRefresh={refresh} />)}</div></details>}
      </section>

      <section className="surface p-5">
        <h2 className="font-semibold">Templates</h2>
        <p className="mt-1 text-sm text-muted-foreground">Copy a starting point and edit it before saving.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {PLAYBOOK_TEMPLATES.map((t) => (
            <div key={t.name} className="rounded-xl border border-border p-4">
              <p className="text-sm font-medium">{t.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>
              <Button size="sm" variant="outline" className="mt-3" disabled={active.length >= data.limit} onClick={() => setEditing({ name: t.name, description: t.description, steps: t.steps.map((s) => ({ ...s })) })}>Use template</Button>
            </div>
          ))}
        </div>
      </section>

      {completed.length > 0 && (
        <section className="surface p-5">
          <h2 className="font-semibold">Save from a completed mission</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {completed.slice(0, 6).map((m) => (
              <Button key={m.id} size="sm" variant="outline" onClick={() => {
                const steps = ((m.plan as { steps?: { agent: string; instruction: string }[] })?.steps ?? []).filter((s) => s.agent !== "verifier" && s.agent !== "lead").map((s) => ({ agent_id: s.agent, instruction: s.instruction }));
                setEditing({ name: m.title.slice(0, 60), description: "", steps, source_mission_id: m.id });
              }}>{m.title}</Button>
            ))}
          </div>
        </section>
      )}

      {editing && <PlaybookEditor state={editing} agents={agents} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
    </div>
  );
}

type EditorState = { id?: string; name: string; description: string; steps: PlaybookStep[]; source_mission_id?: string };

function PlaybookRow({ pb, agents, versions, onEdit, onRefresh }: { pb: PB["playbooks"][number]; agents: ReturnType<typeof stepAgents>; versions: PB["versions"]; onEdit: () => void; onRefresh: () => Promise<unknown> }) {
  const resolve = useAgentIdentities();
  const archive = useServerFn(archivePlaybook);
  const restore = useServerFn(restorePlaybookVersion);
  const steps = pb.steps as PlaybookStep[];
  async function run(fn: () => Promise<unknown>) { try { await fn(); await onRefresh(); } catch (e) { toast.error((e as Error).message); } }
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{pb.name} {pb.archived && <Badge variant="secondary">Archived</Badge>}</p>
        <div className="mt-1 flex items-center gap-1" aria-label="Playbook steps">
          {steps.map((s, i) => <span key={i} title={agents.find((a) => a.id === s.agent_id)?.id ?? s.agent_id} className="grid size-6 place-items-center rounded-full bg-muted text-[10px] font-semibold">{resolve(s.agent_id).initials}</span>)}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Used {pb.used_count} time{pb.used_count === 1 ? "" : "s"}{pb.last_used_at ? ` · last ${new Date(pb.last_used_at).toLocaleDateString()}` : ""} · v{pb.version}</p>
      </div>
      <Button size="sm" variant="outline" onClick={onEdit}>Edit</Button>
      {versions.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-primary"><History className="mr-1 inline size-3.5" />Versions</summary>
          <div className="mt-2 space-y-1">
            {versions.map((v) => (
              <div key={v.id} className="flex items-center gap-2 text-xs">
                <span>v{v.version} · {new Date(v.created_at).toLocaleDateString()}</span>
                <Button size="sm" variant="ghost" aria-label={`Restore version ${v.version}`} onClick={() => run(() => restore({ data: { playbook_id: pb.id, version: v.version } }))}><RotateCcw className="size-3.5" /></Button>
              </div>
            ))}
          </div>
        </details>
      )}
      <Button size="sm" variant="ghost" aria-label={pb.archived ? "Unarchive" : "Archive"} onClick={() => run(() => archive({ data: { id: pb.id, archived: !pb.archived } }))}><Archive className="size-3.5" /></Button>
    </div>
  );
}

function PlaybookEditor({ state, agents, onClose, onSaved }: { state: EditorState; agents: ReturnType<typeof stepAgents>; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(state.name);
  const [description, setDescription] = useState(state.description);
  const [steps, setSteps] = useState<PlaybookStep[]>(state.steps);
  const [busy, setBusy] = useState(false);
  const save = useServerFn(savePlaybook);
  const errors = validatePlaybook({ name, description, steps }, agents);

  function move(i: number, dir: -1 | 1) {
    const next = [...steps];
    const [s] = next.splice(i, 1);
    if (!s) return;
    next.splice(i + dir, 0, s);
    setSteps(next);
  }

  async function submit() {
    if (errors.length || busy) return;
    setBusy(true);
    try {
      await save({ data: { id: state.id, name, description, steps } });
      toast.success("Playbook saved");
      onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <section className="surface p-5" aria-label="Playbook editor">
      <div className="flex items-center justify-between"><h2 className="font-semibold">{state.id ? "Edit playbook" : "New playbook"}</h2><Button size="icon" variant="ghost" aria-label="Close editor" onClick={onClose}><X className="size-4" /></Button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Input aria-label="Playbook name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Playbook description" placeholder="Description (optional)" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="mt-4 space-y-3">
        {steps.map((s, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2 rounded-xl border border-border p-3">
            <div className="flex flex-col">
              <Button size="icon" variant="ghost" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" /></Button>
              <Button size="icon" variant="ghost" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" /></Button>
            </div>
            <select aria-label={`Step ${i + 1} agent`} className="rounded-md border border-border bg-card p-2 text-sm" value={s.agent_id} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, agent_id: e.target.value } : x)))}>
              {agents.map((a) => <option key={a.id} value={a.id} disabled={!a.enabled}>{a.id}</option>)}
            </select>
            <Textarea aria-label={`Step ${i + 1} instruction`} placeholder="What should this agent do?" maxLength={500} value={s.instruction} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, instruction: e.target.value } : x)))} className="min-h-20 min-w-0 basis-full sm:min-h-12 sm:basis-auto sm:flex-1" />
            <Button size="icon" variant="ghost" aria-label={`Remove step ${i + 1}`} disabled={steps.length <= 1} onClick={() => setSteps(steps.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" disabled={steps.length >= 8} onClick={() => setSteps([...steps, { agent_id: "researcher", instruction: "" }])}><Plus className="mr-1 size-3.5" />Add step</Button>
        <Button disabled={busy || errors.length > 0} onClick={submit}>Save playbook</Button>
      </div>
      {errors.length > 0 && <ul className="mt-3 space-y-1 text-sm text-destructive">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </section>
  );
}
