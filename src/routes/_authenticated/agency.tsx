import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Briefcase, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useMyContext } from "@/components/app-shell";
import { LockedPage, usePlan } from "@/components/plan-gate";
import {
  assignProspectWorkspace,
  deleteTask,
  deleteWorkspace,
  getAgencyData,
  saveBranding,
  saveTask,
  saveWorkspace,
} from "@/lib/agency.functions";
import { updateProfile } from "@/lib/profile.functions";
import { listMoveTargets, moveAgencyWorkspace } from "@/lib/connect.functions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/agency")({
  head: () => ({
    meta: [
      { title: "Agency Workflow — Rover" },
      { name: "description", content: "Client workspaces, a task board and branded reports for your agency." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Agency Workflow — Rover" },
      { property: "og:description", content: "Client workspaces, a task board and branded reports for your agency." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AgencyPage,
});

const TASK_COLUMNS = [
  { key: "todo", label: "To do" },
  { key: "in_progress", label: "In progress" },
  { key: "follow_up", label: "Follow-up" },
  { key: "done", label: "Done" },
];

function AgencyPage() {
  const { can, loading } = usePlan();
  return (
    <AppShell title="Agency workflow" subtitle="Organize clients, tasks and branded reports">
      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : can("agency_workflow") ? (
        <AgencyWorkspace />
      ) : (
        <LockedPage
          feature="agency_workflow"
          description="Group prospects by the client you're prospecting for, track tasks on a shared board, and send reports with your own logo and colors."
        />
      )}
    </AppShell>
  );
}

function useAgency() {
  return useQuery({ queryKey: ["agency"], queryFn: () => getAgencyData() });
}

function AgencyWorkspace() {
  return (
    <Tabs defaultValue="clients">
      <TabsList>
        <TabsTrigger value="clients">Client workspaces</TabsTrigger>
        <TabsTrigger value="tasks">Task board</TabsTrigger>
        <TabsTrigger value="branding">Branded reports</TabsTrigger>
      </TabsList>
      <TabsContent value="clients" className="pt-5">
        <Clients />
      </TabsContent>
      <TabsContent value="tasks" className="pt-5">
        <TaskBoard />
      </TabsContent>
      <TabsContent value="branding" className="pt-5">
        <Branding />
      </TabsContent>
    </Tabs>
  );
}

function Clients() {
  const qc = useQueryClient();
  const { data, isLoading } = useAgency();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#102d65");
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ["agency"] }), qc.invalidateQueries({ queryKey: ["prospects"] })]);

  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;
  const unassigned = data.prospects.filter((p) => !p.workspace_id);

  return (
    <div className="space-y-5">
      <form
        className="surface flex flex-col gap-3 p-4 sm:flex-row sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await saveWorkspace({ data: { name, color } });
            setName("");
            await refresh();
            toast.success("Client added");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not add client");
          }
        }}
      >
        <div className="flex-1">
          <Label htmlFor="ws-name">New client</Label>
          <Input id="ws-name" className="mt-1.5 h-11" placeholder="e.g. Fika Cafe Group" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="ws-color">Color</Label>
          <Input id="ws-color" type="color" className="mt-1.5 h-11 w-16 p-1" value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
        <Button type="submit" className="h-11" disabled={!name.trim()}>
          <Plus className="size-4" /> Add client
        </Button>
      </form>

      {data.workspaces.length === 0 ? (
        <div className="surface flex flex-col items-center gap-2 px-6 py-12 text-center">
          <Briefcase className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium">No client workspaces yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Add a client above, then move prospects into it to keep each client's pipeline separate.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.workspaces.map((w) => {
            const items = data.prospects.filter((p) => p.workspace_id === w.id);
            const openTasks = data.tasks.filter((t) => t.workspace_id === w.id && t.status !== "done").length;
            return (
              <article key={w.id} className="surface overflow-hidden">
                <div className="h-1.5" style={{ background: w.color }} />
                <div className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{w.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        {items.length} prospects · {openTasks} open tasks
                      </p>
                      <Link to="/pipeline" search={{ workspace: w.id }} className="mt-2 inline-block text-xs font-medium text-primary hover:underline">View pipeline →</Link>
                    </div>
                    {!w.moved_at && <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${w.name}`}
                      onClick={async () => {
                        await deleteWorkspace({ data: { id: w.id } });
                        await refresh();
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>}
                  </div>
                  {w.moved_at && w.moved_org_id && w.moved_space_id ? (
                    <div role="status" className="mt-3 rounded-md border border-border bg-muted px-3 py-2.5 text-sm">
                      <p className="font-medium">Moved to Workspace · read-only</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Its tasks now live in a client space. No one was invited.</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button asChild size="sm" variant="outline"><Link to="/workspace" search={{ org: w.moved_org_id, space: w.moved_space_id, tab: "tasks" }}>Open client space</Link></Button>
                        <Button asChild size="sm" variant="ghost"><Link to="/workspace" search={{ org: w.moved_org_id, space: w.moved_space_id, tab: "space" }}>Invite your client as a guest</Link></Button>
                      </div>
                    </div>
                  ) : (
                    <MoveToWorkspace workspaceId={w.id} name={w.name} onMoved={refresh} />
                  )}
                  <ul className="mt-3 space-y-1.5">
                    {items.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                        <Link to="/prospects/$id" params={{ id: p.id }} className="truncate hover:underline">
                          {p.business_name}
                        </Link>
                        <button
                          className="text-xs text-muted-foreground hover:text-destructive"
                          onClick={async () => {
                            await assignProspectWorkspace({ data: { prospect_id: p.id, workspace_id: null } });
                            await refresh();
                          }}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  {unassigned.length > 0 && !w.moved_at && (
                    <select
                      aria-label={`Add prospect to ${w.name}`}
                      className="mt-3 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      value=""
                      onChange={async (e) => {
                        if (!e.target.value) return;
                        await assignProspectWorkspace({ data: { prospect_id: e.target.value, workspace_id: w.id } });
                        await refresh();
                      }}
                    >
                      <option value="">+ Add a prospect…</option>
                      {unassigned.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.business_name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MoveToWorkspace({ workspaceId, name, onMoved }: { workspaceId: string; name: string; onMoved: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [org, setOrg] = useState("");
  const [busy, setBusy] = useState(false);
  const targets = useQuery({ queryKey: ["move-targets"], queryFn: () => listMoveTargets(), enabled: open });
  return (
    <>
      <Button variant="outline" size="sm" className="mt-3" onClick={() => setOpen(true)}>Move to Workspace</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="app-theme">
          <DialogHeader>
            <DialogTitle>Move {name} to Workspace</DialogTitle>
            <DialogDescription>Rover creates (or reuses) a client space, copies your tasks into an "Imported" list and keeps their dates. This client workspace then becomes read-only. Nobody is invited automatically.</DialogDescription>
          </DialogHeader>
          {targets.isPending ? <p className="text-sm text-muted-foreground">Loading organizations…</p> : !targets.data?.length ? (
            <p className="text-sm text-muted-foreground">You need to be a manager, admin or owner in an organization. <Link to="/workspace" className="text-primary hover:underline">Open Workspace</Link></p>
          ) : (
            <form className="space-y-4" onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const r = await moveAgencyWorkspace({ data: { workspaceId, orgId: org } });
                toast.success(`Moved. ${r.created} task${r.created === 1 ? "" : "s"} copied${r.skipped ? `, ${r.skipped} already there` : ""}.`);
                setOpen(false);
                await onMoved();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not move this client.");
              } finally { setBusy(false); }
            }}>
              <div>
                <Label htmlFor={`move-org-${workspaceId}`}>Organization</Label>
                <select id={`move-org-${workspaceId}`} className="mt-1.5 h-10 w-full rounded-md border border-border bg-background px-2 text-sm" value={org} onChange={(e) => setOrg(e.target.value)} required>
                  <option value="">Choose an organization…</option>
                  {targets.data.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.role})</option>)}
                </select>
              </div>
              <Button disabled={busy || !org}>{busy ? "Moving…" : "Move to Workspace"}</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function TaskBoard() {
  const qc = useQueryClient();
  const { data, isLoading } = useAgency();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [ws, setWs] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["agency"] });

  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;
  const wsById = Object.fromEntries(data.workspaces.map((w) => [w.id, w]));
  const prospectById = Object.fromEntries(data.prospects.map((p) => [p.id, p]));

  async function move(id: string, status: string) {
    await saveTask({ data: { id, status } });
    await refresh();
  }

  return (
    <div className="space-y-5">
      <form
        className="surface flex flex-col gap-3 p-4 lg:flex-row lg:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await saveTask({ data: { title, due_date: due || null, workspace_id: ws || null } });
            setTitle("");
            setDue("");
            await refresh();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not add task");
          }
        }}
      >
        <div className="flex-1">
          <Label htmlFor="task-title">New task</Label>
          <Input id="task-title" className="mt-1.5 h-11" placeholder="e.g. Send audit to Nova Dental" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="task-due">Due</Label>
          <Input id="task-due" type="date" className="mt-1.5 h-11" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="task-ws">Client</Label>
          <select id="task-ws" className="mt-1.5 h-11 w-full rounded-md border border-border bg-background px-2 text-sm lg:w-44" value={ws} onChange={(e) => setWs(e.target.value)}>
            <option value="">No client</option>
            {data.workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" className="h-11" disabled={!title.trim()}>
          <Plus className="size-4" /> Add task
        </Button>
      </form>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {TASK_COLUMNS.map((col) => {
          const items = data.tasks.filter((t) => t.status === col.key);
          return (
            <div
              key={col.key}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragId) move(dragId, col.key);
                setDragId(null);
              }}
              className="rounded-xl border border-border bg-secondary/40 p-2"
            >
              <div className="flex items-center justify-between px-2 py-1.5">
                <h3 className="text-xs font-semibold tracking-wide uppercase">{col.label}</h3>
                <span className="text-xs text-muted-foreground">{items.length}</span>
              </div>
              <div className="mt-1 flex min-h-24 flex-col gap-2">
                {items.map((t) => {
                  const w = t.workspace_id ? wsById[t.workspace_id] : null;
                  const overdue = t.due_date && t.status !== "done" && t.due_date < new Date().toISOString().slice(0, 10);
                  return (
                    <article key={t.id} draggable onDragStart={() => setDragId(t.id)} className="surface cursor-grab p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className={cn("text-sm font-medium", t.status === "done" && "text-muted-foreground line-through")}>{t.title}</p>
                        <button
                          aria-label="Delete task"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={async () => {
                            await deleteTask({ data: { id: t.id } });
                            await refresh();
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {w && (
                          <span className="inline-flex items-center gap-1">
                            <span className="size-2 rounded-full" style={{ background: w.color }} /> {w.name}
                          </span>
                        )}
                        {t.prospect_id && prospectById[t.prospect_id] && <span>{prospectById[t.prospect_id]?.business_name}</span>}
                        {t.due_date && (
                          <span className={cn("inline-flex items-center gap-1", overdue && "text-destructive")}>
                            <CalendarDays className="size-3" /> {t.due_date}
                          </span>
                        )}
                      </div>
                      <select
                        aria-label="Move task"
                        value={t.status}
                        onChange={(e) => move(t.id, e.target.value)}
                        className="mt-2 w-full rounded border border-border bg-background px-1 py-0.5 text-xs"
                      >
                        {TASK_COLUMNS.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </article>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Branding() {
  const qc = useQueryClient();
  const { data: me } = useMyContext();
  const [agencyName, setAgencyName] = useState("");
  const [color, setColor] = useState("#102d65");
  const [logo, setLogo] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!me?.profile) return;
    setAgencyName(me.profile.agency_name ?? "");
    setColor(me.profile.brand_color ?? "#102d65");
    setLogo(me.profile.brand_logo_url ?? "");
  }, [me?.profile]);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form
        className="surface space-y-4 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          try {
            await Promise.all([
              updateProfile({ data: { agency_name: agencyName } }),
              saveBranding({ data: { brand_color: color, brand_logo_url: logo || null } }),
            ]);
            await qc.invalidateQueries({ queryKey: ["me"] });
            toast.success("Branding saved");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not save branding");
          } finally {
            setSaving(false);
          }
        }}
      >
        <div>
          <h3 className="font-semibold">Your report branding</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Exported PDF reports show your logo, name and color instead of Rover's.
          </p>
        </div>
        <div>
          <Label htmlFor="b-name">Agency name</Label>
          <Input id="b-name" className="mt-1.5 h-11" value={agencyName} onChange={(e) => setAgencyName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="b-logo">Logo link (https://…)</Label>
          <Input id="b-logo" className="mt-1.5 h-11" placeholder="https://youragency.com/logo.png" value={logo} onChange={(e) => setLogo(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="b-color">Brand color</Label>
          <Input id="b-color" type="color" className="mt-1.5 h-11 w-20 p-1" value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save branding"}
        </Button>
      </form>

      <div className="surface p-6">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Preview</p>
        <div className="mt-4 rounded-lg border border-border bg-background p-5">
          <div className="flex items-center justify-between border-b-4 pb-3" style={{ borderColor: color }}>
            {logo ? <img src={logo} alt="" className="h-8 object-contain" /> : <span className="text-xs text-muted-foreground">Your logo</span>}
            <span className="text-sm font-semibold" style={{ color }}>
              {agencyName || "Your agency"}
            </span>
          </div>
          <h4 className="mt-4 font-semibold">Opportunity report — Example Business</h4>
          <div className="mt-3 space-y-2">
            <div className="h-2 w-full rounded bg-secondary" />
            <div className="h-2 w-5/6 rounded bg-secondary" />
            <div className="h-2 w-2/3 rounded bg-secondary" />
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Prepared by {agencyName || "your agency"}</p>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Open any prospect and click Export PDF to use it.</p>
      </div>
    </div>
  );
}
