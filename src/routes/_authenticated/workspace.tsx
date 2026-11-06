import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Plus, UserPlus, FileText, Copy, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { WorkspaceChat } from "@/components/workspace-chat";
import { WorkspaceTasks } from "@/components/workspace-tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WORKSPACE_ROLES, mayInvite, type InviteRole } from "@/lib/workspaces";
import {
  listWorkspaceOrgs,
  getWorkspace,
  createOrganization,
  createSpace,
  saveSpaceTask,
  saveSpaceDoc,
  createWorkspaceInvite,
  revokeWorkspaceInvite,
} from "@/lib/workspaces.functions";

const orgOptions = queryOptions({
  queryKey: ["workspace-orgs"],
  queryFn: () => listWorkspaceOrgs(),
});
export const Route = createFileRoute("/_authenticated/workspace")({
  validateSearch: z.object({
    org: z.string().uuid().optional().catch(undefined),
    space: z.string().uuid().optional().catch(undefined),
    channel: z.string().uuid().optional().catch(undefined),
    message: z.string().uuid().optional().catch(undefined),
    tab: z.enum(["chat", "space", "tasks", "my-work"]).optional().catch(undefined),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(orgOptions),
  head: () => ({
    meta: [
      { title: "Workspace Collaboration — Rover" },
      {
        name: "description",
        content: "Team channels, private conversations and shared spaces in Rover.",
      },
      { property: "og:title", content: "Workspace Collaboration — Rover" },
      {
        property: "og:description",
        content: "Collaborate safely in team, client and shared spaces.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: WorkspacePage,
});
function WorkspacePage() {
  const { data: orgs, refetch: refreshOrgs } = useSuspenseQuery(orgOptions);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const orgId = search.org ?? orgs[0]?.id;
  const { data, error, refetch } = useQuery({
    queryKey: ["workspace", orgId, search.space],
    queryFn: () => {
      if (!orgId) throw new Error("Choose an organization.");
      return getWorkspace({ data: { orgId, spaceId: search.space } });
    },
    enabled: Boolean(orgId),
  });
  const [modal, setModal] = useState<"org" | "space" | "doc" | "invite" | null>(null);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [docId, setDocId] = useState<string>();
  const [kind, setKind] = useState<"team" | "client" | "shared">("client");
  const [task, setTask] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = data?.selected;
  const write = data && data.role !== "guest";
  const manage = data?.role === "owner" || data?.role === "admin";
  async function action(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    try {
      await fn();
      await refetch();
      after?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  function open(value: typeof modal) {
    setName("");
    setBody("");
    setDocId(undefined);
    setModal(value);
  }
  return (
    <AppShell
      title="Workspace"
      subtitle={orgs.find((o) => o.id === orgId)?.name ?? "Organizations & collaboration"}
      actions={
        <>
          {(manage || data?.role === "manager") && (
            <Button onClick={() => open("invite")}>
              <UserPlus className="size-4" />
              Invite
            </Button>
          )}
          <Button variant="outline" onClick={() => open("org")}>
            <Plus className="size-4" />
            Organization
          </Button>
        </>
      }
    >
      {!orgs.length ? (
        <div className="py-20 text-center">
          <h2 className="mb-4 text-xl font-semibold">Your shared workspace</h2>
          <p className="mb-6 text-sm text-muted-foreground">No organizations yet.</p>
          <Button onClick={() => open("org")}>Create organization</Button>
        </div>
      ) : (search.tab === "tasks" || search.tab === "my-work") && orgId ? (
        data ? <WorkspaceTasks orgId={orgId} orgs={orgs} workspace={data} spaceId={selected} mode={search.tab === "my-work" ? "mine" : "space"}
          onOrg={org => navigate({ search: { org, tab: search.tab === "my-work" ? "my-work" : "tasks" } })}
          onSpace={space => navigate({ search: { org: orgId, space, tab: "tasks" } })}
          onMode={mode => navigate({ search: { org: orgId, ...(mode === "space" && selected ? { space: selected } : {}), tab: mode === "mine" ? "my-work" : "tasks" } })}
          onChat={() => navigate({ search: { org: orgId } })} /> : <p className="py-16 text-center text-sm text-muted-foreground">Loading workspace…</p>
      ) : search.tab !== "space" && orgId ? (
        <WorkspaceChat orgId={orgId} orgs={orgs} workspace={data} channelId={search.channel} messageId={search.message}
          onOrg={org => navigate({ search: { org } })}
          onChannel={(channel, message) => navigate({ search: { org: orgId, channel, message } })}
          onSpace={space => navigate({ search: { org: orgId, space, tab: "space" } })}
          onTasks={space => navigate({ search: { org: orgId, space, tab: "tasks" } })}
          onMyWork={() => navigate({ search: { org: orgId, tab: "my-work" } })}
          onInvite={() => open("invite")} />
      ) : (
        <>
          <Button variant="outline" className="mb-4" onClick={() => navigate({ search: { org: orgId } })}>Back to chat</Button>
          <div className="mb-6 flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-60">
              <Label>Organization</Label>
              <Select value={orgId ?? ""} onValueChange={(org) => navigate({ search: { org } })}>
                <SelectTrigger aria-label="Organization" className="mt-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="app-theme">
                  {orgs.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full sm:w-60">
              <Label>Space</Label>
              <Select
                value={selected ?? ""}
                onValueChange={(space) => navigate({ search: { org: orgId, space } })}
              >
                <SelectTrigger aria-label="Space" className="mt-2">
                  <SelectValue placeholder="No assigned spaces" />
                </SelectTrigger>
                <SelectContent className="app-theme">
                  {data?.spaces.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} · {s.kind}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {manage && (
              <Button variant="outline" onClick={() => open("space")}>
                <Plus className="size-4" />
                Space
              </Button>
            )}
            {data && (
              <span className="mb-2 text-xs capitalize text-muted-foreground">{data.role}</span>
            )}
          </div>
          {error ? (
            <p role="alert" className="text-destructive">
              {error.message}
              <Button onClick={() => refetch()} variant="outline">
                Retry
              </Button>
            </p>
          ) : !data ? (
            <p>Loading workspace…</p>
          ) : (
            <Tabs defaultValue="tasks" key={`${orgId}:${selected}`}>
              <TabsList className="max-w-full">
                <TabsTrigger value="tasks">Tasks</TabsTrigger>
                <TabsTrigger value="docs">Docs</TabsTrigger>
                <TabsTrigger value="members">Members</TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>
              <TabsContent value="tasks" className="pt-6">
                {write && selected && (
                  <form
                    className="mb-6 flex flex-col gap-3 sm:flex-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!orgId || !selected) return;
                      action(
                        () =>
                          saveSpaceTask({
                            data: {
                              orgId,
                              spaceId: selected,
                              title: task,
                              status: "todo",
                              ...(due ? { dueDate: due } : {}),
                            },
                          }),
                        () => {
                          setTask("");
                          setDue("");
                        },
                      );
                    }}
                  >
                    <Input
                      aria-label="Task title"
                      placeholder="New task"
                      value={task}
                      onChange={(e) => setTask(e.target.value)}
                      required
                      maxLength={300}
                      className="min-w-0 flex-1"
                    />
                    <Input
                      aria-label="Task due date"
                      type="date"
                      value={due}
                      onChange={(e) => setDue(e.target.value)}
                      className="sm:w-44"
                    />
                    <Button disabled={busy || !task.trim()}>
                      <Plus className="size-4" />
                      Add task
                    </Button>
                  </form>
                )}
                {!data.tasks.length && <Empty title="No tasks" />}
                <div className="divide-y divide-border">
                  {data.tasks.map((t) => (
                    <div key={t.id} className="flex items-center gap-3 py-4">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-medium">{t.title}</p>
                        {t.due_date && (
                          <p className="mt-1 text-xs text-muted-foreground">Due {t.due_date}</p>
                        )}
                      </div>
                      {write ? (
                        <Select
                          value={t.status}
                          onValueChange={(status: "todo" | "in_progress" | "done") => {
                            if (!orgId || !selected) return;
                            action(() =>
                              saveSpaceTask({
                                data: {
                                  orgId,
                                  spaceId: selected,
                                  id: t.id,
                                  title: t.title,
                                  status,
                                  ...(t.due_date ? { dueDate: t.due_date } : {}),
                                },
                              }),
                            );
                          }}
                        >
                          <SelectTrigger
                            aria-label={`Status of ${t.title}`}
                            className="w-32 shrink-0"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="app-theme">
                            <SelectItem value="todo">To do</SelectItem>
                            <SelectItem value="in_progress">In progress</SelectItem>
                            <SelectItem value="done">Done</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {t.status.replaceAll("_", " ")}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </TabsContent>
              <TabsContent value="docs" className="pt-6">
                {write && selected && (
                  <Button className="mb-5" onClick={() => open("doc")}>
                    <Plus className="size-4" />
                    New document
                  </Button>
                )}
                {!data.docs.length && <Empty title="No documents" />}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {data.docs.map((d) => (
                    <article key={d.id} className="rounded-2xl border border-border bg-card p-5">
                      <FileText className="mb-4 size-6 text-primary" />
                      <h3 className="break-words font-semibold">{d.title}</h3>
                      <p className="my-3 line-clamp-3 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                        {d.body}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setName(d.title);
                          setBody(d.body);
                          setDocId(d.id);
                          setModal("doc");
                        }}
                      >
                        {write ? "Open & edit" : "Open document"}
                      </Button>
                    </article>
                  ))}
                </div>
              </TabsContent>
              <TabsContent value="members" className="pt-6">
                <div className="divide-y divide-border">
                  {data.members.map((m) => (
                    <div key={m.user_id} className="flex flex-col gap-2 py-4 sm:flex-row">
                      <div className="min-w-0 flex-1">
                        <p className="break-all text-sm font-medium">{m.email}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {WORKSPACE_ROLES[m.role as keyof typeof WORKSPACE_ROLES]}
                        </p>
                      </div>
                      <span className="text-xs capitalize text-muted-foreground">
                        {m.role}
                        {m.credit_limit_month !== null &&
                          ` · ${m.credit_limit_month} credits/month`}
                      </span>
                    </div>
                  ))}
                </div>
                {data.invites.length > 0 && (
                  <h3 className="mt-8 mb-4 font-semibold">Pending invitations</h3>
                )}
                {data.invites.map((i) => (
                  <div key={i.id} className="flex items-center gap-3 border-b border-border py-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-all text-sm">{i.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.role} ·{" "}
                        {new Date(i.expires_at) <= new Date()
                          ? "Expired"
                          : `Expires ${new Date(i.expires_at).toLocaleDateString()}`}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Revoke invitation to ${i.email}`}
                      onClick={() => action(() => revokeWorkspaceInvite({ data: { id: i.id } }))}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                ))}
              </TabsContent>
              <TabsContent value="activity" className="pt-6">
                {!data.activity.length && <Empty title="No activity yet" />}
                <ol className="divide-y divide-border">
                  {data.activity.map((a) => (
                    <li key={a.id} className="py-4">
                      <p className="break-words text-sm">{a.detail}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {new Date(a.created_at).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ol>
              </TabsContent>
            </Tabs>
          )}
        </>
      )}
      <Dialog
        open={modal !== null && modal !== "invite"}
        onOpenChange={(v) => {
          if (!v) setModal(null);
        }}
      >
        <DialogContent className="app-theme max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {modal === "org"
                ? "Create organization"
                : modal === "space"
                  ? "Create space"
                  : "Document"}
            </DialogTitle>
          </DialogHeader>
          {modal === "doc" && !write ? (
            <div className="whitespace-pre-wrap break-words text-sm">{body}</div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                action(
                  async () => {
                    if (modal === "org") {
                      const r = await createOrganization({ data: { name } });
                      await refreshOrgs();
                      await navigate({ search: { org: r.id } });
                    } else if (modal === "space" && orgId)
                      await createSpace({ data: { orgId, name, kind } });
                    else if (modal === "doc" && orgId && selected)
                      await saveSpaceDoc({
                        data: {
                          orgId,
                          spaceId: selected,
                          ...(docId ? { id: docId } : {}),
                          title: name,
                          body,
                        },
                      });
                  },
                  () => setModal(null),
                );
              }}
            >
              <Label htmlFor="workspace-item-name">{modal === "doc" ? "Title" : "Name"}</Label>
              <Input
                id="workspace-item-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={modal === "doc" ? 200 : 120}
              />
              {modal === "space" && (
                <>
                  <Label>Kind</Label>
                  <Select value={kind} onValueChange={(v: typeof kind) => setKind(v)}>
                    <SelectTrigger aria-label="Space kind">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="app-theme">
                      <SelectItem value="team">Team</SelectItem>
                      <SelectItem value="client">Client</SelectItem>
                      <SelectItem value="shared">Shared</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}
              {modal === "doc" && (
                <>
                  <Label htmlFor="doc-body">Content</Label>
                  <Textarea
                    id="doc-body"
                    className="min-h-60"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    maxLength={50000}
                  />
                </>
              )}
              <Button disabled={busy || !name.trim()}>
                {modal === "org"
                  ? "Create organization"
                  : modal === "space"
                    ? "Create space"
                    : "Save document"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {data && orgId && (
        <InviteDialog
          key={orgId}
          open={modal === "invite"}
          close={() => setModal(null)}
          orgId={orgId}
          data={data}
          refresh={() => refetch()}
        />
      )}
    </AppShell>
  );
}
function Empty({ title }: { title: string }) {
  return <p className="py-16 text-center text-sm text-muted-foreground">{title}</p>;
}
function InviteDialog({
  open,
  close,
  orgId,
  data,
  refresh,
}: {
  open: boolean;
  close: () => void;
  orgId: string;
  data: Awaited<ReturnType<typeof getWorkspace>>;
  refresh: () => Promise<unknown>;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("member");
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const eligible = data.spaces.filter((s) => role !== "guest" || s.kind === "client");
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="app-theme max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite to workspace</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setLink("");
            try {
              const r = await createWorkspaceInvite({
                data: { orgId, email, role, spaceIds: ids },
              });
              setLink(`${window.location.origin}/join#${r.token}`);
              await refresh();
              toast.success("Invitation created", {
                description: "Email not sent: sender domain is not configured.",
              });
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Could not invite.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              maxLength={254}
            />
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={role}
              onValueChange={(v: InviteRole) => {
                setRole(v);
                setIds([]);
              }}
            >
              <SelectTrigger aria-label="Invitation role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="app-theme">
                {(["admin", "manager", "member", "guest"] as InviteRole[])
                  .filter((r) => mayInvite(data.role, r))
                  .map((r) => (
                    <SelectItem key={r} value={r}>
                      <span className="capitalize">{r}</span>
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <p className="text-xs leading-relaxed text-muted-foreground">{WORKSPACE_ROLES[role]}</p>
          </div>
          <fieldset className="space-y-3">
            <legend className="mb-3 text-sm font-medium">Spaces</legend>
            {!eligible.length && (
              <p className="text-sm text-muted-foreground">No eligible spaces.</p>
            )}
            {eligible.map((s) => (
              <label key={s.id} className="flex items-center gap-3 text-sm">
                <Checkbox
                  checked={ids.includes(s.id)}
                  onCheckedChange={(checked) =>
                    setIds((prev) =>
                      checked
                        ? role === "guest"
                          ? [s.id]
                          : [...prev.filter((id) => id !== s.id), s.id]
                        : prev.filter((id) => id !== s.id),
                    )
                  }
                />
                <span>
                  {s.name} <span className="text-xs text-muted-foreground">· {s.kind}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">
            Valid for 7 days. Email sending awaits sender-domain setup.
          </p>
          <Button disabled={busy || !ids.length}>{busy ? "Creating…" : "Create invitation"}</Button>
          {link && (
            <div className="space-y-2 border-t border-border pt-4">
              <Label>Join link</Label>
              <Input readOnly value={link} aria-label="Join link" />
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    toast.success("Join link copied");
                  } catch {
                    toast.error("Select the join link to copy it.");
                  }
                }}
              >
                <Copy className="size-4" />
                Copy link
              </Button>
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
