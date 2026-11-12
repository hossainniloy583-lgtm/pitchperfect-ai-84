import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, MessageSquareQuote } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/data-bits";
import { listOutreach } from "@/lib/prospects.functions";
import { CHANNELS } from "@/lib/prospectiq";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CourtBadge, DraftActions, DraftOpenCheck } from "@/components/court-shared";
import { ClientShareButton } from "@/components/client-share-button";
import { useAccountScope } from "@/lib/account-scope";
import { Checkbox } from "@/components/ui/checkbox";
import { SenderIdentitySelect } from "@/components/sender-identity-select";

export const Route = createFileRoute("/_authenticated/outreach")({
  head: () => ({
    meta: [
      { title: "Outreach — Rover" },
      { name: "description", content: "Every personalized message Rover has written for you." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Outreach — Rover" },
      { property: "og:description", content: "Every personalized message written for your prospects." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OutreachPage,
});

function OutreachPage() {
  const account = useAccountScope();
  const [selected, setSelected] = useState<string[]>([]);
  const { data, isLoading } = useQuery({ queryKey: ["outreach"], queryFn: () => listOutreach() });
  const [channel, setChannel] = useState("all");

  const rows = useMemo(
    () => (data ?? []).filter((m) => channel === "all" || m.channel === channel),
    [data, channel],
  );

  return (
    <AppShell title="Outreach" subtitle="Messages generated from your prospect reports">
      <div className="mb-5 flex flex-wrap gap-2">
        {account.scope && <ClientShareButton orgId={account.scope.orgId} spaceId={account.scope.spaceId} ids={selected} kind="drafts" />}
        {[{ key: "all", label: "All" }, ...CHANNELS].map((c) => (
          <Button
            key={c.key}
            type="button"
            aria-pressed={channel === c.key}
            onClick={() => setChannel(c.key)}
            className={cn(
              "rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors",
              channel === c.key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:bg-secondary",
            )}
          >
            {c.label}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<MessageSquareQuote className="size-5" />}
          title="No messages yet"
          body="Analyze a prospect and Rover writes outreach for every channel."
          action={
            <Button asChild>
              <Link to="/prospects/new">Analyze Prospect</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {rows.map((m) => {
            const label = CHANNELS.find((c) => c.key === m.channel)?.label ?? m.channel;
            const prospect = (m as { prospects?: { business_name: string } | null }).prospects;
            return (
              <article key={m.id} className="surface flex min-w-0 flex-col p-5">
                {account.scope && <label className="mb-3 flex items-center gap-2 text-sm"><Checkbox checked={selected.includes(m.id)} onCheckedChange={v => setSelected(ids => v === true ? [...ids, m.id] : ids.filter(id => id !== m.id))} />Select {label} draft</label>}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      to="/prospects/$id"
                      params={{ id: m.prospect_id }}
                      className="block truncate font-medium hover:underline"
                    >
                      {prospect?.business_name ?? "Prospect"}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {label} · {formatDistanceToNow(new Date(m.created_at), { addSuffix: true })}
                    </p>
                  </div>
                </div>
                <p className="mt-4 line-clamp-[10] text-sm whitespace-pre-wrap text-muted-foreground">
                  {m.content}
                </p>
                <DraftOpenCheck prospectId={m.prospect_id} channel={m.channel} body={m.content}/>
                <CourtBadge prospectId={m.prospect_id} channel={m.channel}/>
                <SenderIdentitySelect draftId={m.id} channel={m.channel} currentIdentityId={m.sender_identity_id} />
                <div className="mt-3 flex flex-wrap gap-2"><DraftActions prospectId={m.prospect_id} channel={m.channel} body={m.content}/></div>
              </article>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
