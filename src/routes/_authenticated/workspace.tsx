import { createFileRoute, Link } from "@tanstack/react-router";
import { showWorkspaceRoverTab } from "@/lib/agency-clients";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Plus, UserPlus, FileText, Copy, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { WorkspaceChat } from "@/components/workspace-chat";
import { WorkspaceTasks } from "@/components/workspace-tasks";
import { WorkspaceTaskPanel } from "@/components/workspace-task-panel";
import { WorkspaceDocs } from "@/components/workspace-docs";
import { WorkspaceInbox } from "@/components/workspace-inbox";
import { WorkspaceSearch, type SearchPick } from "@/components/workspace-search";
import { WorkspaceProfileSheet } from "@/components/workspace-profile";
import { useWorkspacePeople } from "@/hooks/use-workspace-people";
import type { InboxTarget } from "@/lib/inbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspaceSettings } from "@/components/workspace-connect";
import { OrgKnowledge } from "@/components/org-knowledge-panels";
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
    thread: z.string().uuid().optional().catch(undefined),
    task: z.string().uuid().optional().catch(undefined),
    doc: z.string().uuid().optional().catch(undefined),
    tab: z.enum(["chat", "space", "tasks", "my-work", "docs", "inbox", "settings"]).optional().catch(undefined),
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
  const [modal, setModal] = useState<"org" | "space" | "invite" | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"team" | "client" | "shared">("client");
  const [busy, setBusy] = useState(false);
  const selected = data?.selected;
  const manage = data?.role === "owner" || data?.role === "admin";
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const { people } = useWorkspacePeople(orgId);
  const me = people.find(p => p.is_self);
  useEffect(() => {
    function keys(e: KeyboardEvent) { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); } }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  function openTarget(target: InboxTarget | SearchPick) {
    if (!orgId) return;
    if (target.type === "message") {
      const root = "rootId" in target ? target.rootId : target.messageId;
      void navigate({ search: { org: orgId, channel: target.channelId, message: root, ...(root !== target.messageId ? { thread: root } : {}) } });
    }
    else if (target.type === "task") void navigate({ search: { ...search, org: orgId, tab: search.tab === "tasks" || search.tab === "my-work" ? undefined : search.tab, task: target.taskId } });
    else if (target.type === "doc") void navigate({ search: { org: orgId, space: target.spaceId, tab: "docs", doc: target.docId } });
    else if (target.type === "prospect") void navigate({ to: "/prospects/$id", params: { id: target.prospectId }, search: { account: target.spaceId, account_org: target.orgId } });
    else setProfileId(target.userId);
  }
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
      ) : search.tab === "settings" && orgId ? (
        <WorkspaceSettings orgId={orgId} onBack={() => navigate({ search: { org: orgId } })} />
      ) : search.tab === "inbox" && orgId ? (
        <WorkspaceInbox orgId={orgId} timezone={me?.timezone ?? undefined} onBack={() => navigate({ search: { org: orgId } })} onOpen={openTarget} />
      ) : search.tab === "docs" && orgId ? (
        data ? <WorkspaceDocs orgId={orgId} orgs={orgs} workspace={data} spaceId={selected} docId={search.doc}
          onOrg={org => navigate({ search: { org, tab: "docs" } })}
          onSpace={space => navigate({ search: { org: orgId, space, tab: "docs" } })}
          onDoc={doc => navigate({ search: { org: orgId, ...(selected ? { space: selected } : {}), tab: "docs", ...(doc ? { doc } : {}) } })}
          onChat={() => navigate({ search: { org: orgId } })}
          onTasks={space => navigate({ search: { org: orgId, space, tab: "tasks" } })}
          onOpenTask={task => navigate({ search: { ...search, task } })} /> : <p className="py-16 text-center text-sm text-muted-foreground">Loading workspace…</p>
      ) : (search.tab === "tasks" || search.tab === "my-work") && orgId ? (
        data ? <WorkspaceTasks orgId={orgId} orgs={orgs} workspace={data} spaceId={selected} mode={search.tab === "my-work" ? "mine" : "space"}
          onOrg={org => navigate({ search: { org, tab: search.tab === "my-work" ? "my-work" : "tasks" } })}
          onSpace={space => navigate({ search: { org: orgId, space, tab: "tasks" } })}
          onMode={mode => navigate({ search: { org: orgId, ...(mode === "space" && selected ? { space: selected } : {}), tab: mode === "mine" ? "my-work" : "tasks" } })}
          onChat={() => navigate({ search: { org: orgId } })}
          onDocs={space => navigate({ search: { org: orgId, space, tab: "docs" } })} /> : <p className="py-16 text-center text-sm text-muted-foreground">Loading workspace…</p>
      ) : search.tab !== "space" && orgId ? (
        <WorkspaceChat orgId={orgId} orgs={orgs} workspace={data} channelId={search.channel} messageId={search.message} threadId={search.thread}
          onOrg={org => navigate({ search: { org } })}
          onChannel={(channel, message) => navigate({ search: { org: orgId, channel, message } })}
          onSpace={space => navigate({ search: { org: orgId, space, tab: "space" } })}
          onTasks={space => navigate({ search: { org: orgId, space, tab: "tasks" } })}
          onMyWork={() => navigate({ search: { org: orgId, tab: "my-work" } })}
          onDocs={space => navigate({ search: { org: orgId, space, tab: "docs" } })}
          onOpenTask={task => navigate({ search: { ...search, task } })}
          onInbox={() => navigate({ search: { org: orgId, tab: "inbox" } })}
          onSettings={() => navigate({ search: { org: orgId, tab: "settings" } })}
          onSearch={() => setSearchOpen(true)}
          onProfile={id => setProfileId(id)}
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
                {data.role !== "guest" && selected && <TabsTrigger value="knowledge">Knowledge</TabsTrigger>}
                {selected && showWorkspaceRoverTab(data.role, data.spaces.find(s => s.id === selected)?.kind ?? "") && <TabsTrigger value="rover">Rover</TabsTrigger>}
              </TabsList>
              <TabsContent value="tasks" className="pt-6">
                {orgId && <WorkspaceTasks orgId={orgId} orgs={orgs} workspace={data} spaceId={selected} mode="space"
                  onOrg={org => navigate({ search: { org, tab: "tasks" } })}
                  onSpace={space => navigate({ search: { org: orgId, space, tab: "space" } })}
                  onMode={mode => navigate({ search: { org: orgId, ...(mode === "space" && selected ? { space: selected } : {}), tab: mode === "mine" ? "my-work" : "tasks" } })}
                  onChat={() => navigate({ search: { org: orgId } })} />}
              </TabsContent>
              <TabsContent value="docs" className="pt-6">
                <div className="py-12 text-center">
                  <FileText className="mx-auto mb-3 size-7 text-primary" />
                  <p className="text-sm text-muted-foreground">
                    {data.docs.filter((d) => !d.archived_at).length} page{data.docs.filter((d) => !d.archived_at).length === 1 ? "" : "s"} in this space.
                  </p>
                  <Button className="mt-4" onClick={() => navigate({ search: { org: orgId, ...(selected ? { space: selected } : {}), tab: "docs" } })}>
                    Open Docs
                  </Button>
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
              {data.role !== "guest" && selected && orgId && (
                <TabsContent value="knowledge" className="pt-6">
                  <OrgKnowledge orgId={orgId} spaceId={selected} />
                </TabsContent>
              )}
              {selected && orgId && showWorkspaceRoverTab(data.role, data.spaces.find(s => s.id === selected)?.kind ?? "") && (
                <TabsContent value="rover" className="pt-6">
                  <div className="surface p-6"><h3 className="font-semibold">Rover for {data.spaces.find(s => s.id === selected)?.name}</h3><p className="mt-1 text-sm text-muted-foreground">Open this client's scoped prospects or pipeline. Guests never see client data here.</p><div className="mt-4 flex flex-wrap gap-2"><Button asChild><Link to="/prospects" search={{ account: selected, account_org: orgId }}>Open client Prospects</Link></Button><Button asChild variant="outline"><Link to="/pipeline" search={{ account: selected, account_org: orgId }}>Open client Pipeline</Link></Button></div></div>
                </TabsContent>
              )}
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
      {orgId && <WorkspaceSearch orgId={orgId} open={searchOpen} onOpenChange={setSearchOpen} onPick={openTarget} />}
      {orgId && <WorkspaceProfileSheet orgId={orgId} personId={profileId} onClose={() => setProfileId(null)} />}
      {data && orgId && search.task && search.tab !== "tasks" && search.tab !== "my-work" && <WorkspaceTaskPanel taskId={search.task} orgId={orgId} role={data.role} onClose={() => navigate({ search: { ...search, task: undefined } })} onOpenTask={task => navigate({ search: { ...search, task } })} />}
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
                : "Create space"}
            </DialogTitle>
          </DialogHeader>
          {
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
                  },
                  () => setModal(null),
                );
              }}
            >
              <Label htmlFor="workspace-item-name">Name</Label>
              <Input
                id="workspace-item-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={120}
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
              <Button disabled={busy || !name.trim()}>
                {modal === "org"
                  ? "Create organization"
                  : "Create space"}
              </Button>
            </form>
          }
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
