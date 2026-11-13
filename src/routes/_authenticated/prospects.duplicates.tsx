import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Merge } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { AccountDenied, useAccountScope } from "@/lib/account-scope";
import { listProspectDuplicateGroups, mergeProspects } from "@/lib/prospect-duplicates.functions";

export const Route = createFileRoute("/_authenticated/prospects/duplicates")({
  head: () => ({ meta: [{ title: "Possible duplicates — Rover" }, { name: "description", content: "Review and merge possible duplicate prospects within one account." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Possible duplicates — Rover" }, { property: "og:description", content: "Review and merge possible duplicate prospects within one account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: DuplicateProspects,
});

function DuplicateProspects() {
  const acct = useAccountScope(), queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { data: groups, error, refetch } = useQuery({ queryKey: ["prospect-duplicates", acct.key], queryFn: () => listProspectDuplicateGroups({ data: { scope: acct.scope } }), enabled: acct.ready, retry: false });
  const merge = async (keepId: string, dropId: string) => {
    setBusy(true);
    try { await mergeProspects({ data: { keepId, dropId, scope: acct.scope } }); await Promise.all([refetch(), queryClient.invalidateQueries({ queryKey: ["prospect-page"] })]); toast.success("Prospects merged"); }
    catch (cause) { toast.error(cause instanceof Error ? cause.message : "Merge failed"); }
    finally { setBusy(false); }
  };
  return <AppShell title="Possible duplicates" subtitle="Matches share a normalized website domain or name and city within this account." actions={<Button asChild variant="outline"><Link to="/prospects">All prospects</Link></Button>}>
    {acct.denied || error ? <AccountDenied /> : !groups?.length ? <div className="surface p-8 text-center"><h2 className="font-semibold">No possible duplicates</h2><p className="mt-2 text-sm text-muted-foreground">This account has no matching domains or name-and-city pairs.</p></div> : <div className="space-y-4">{groups.map((group) => <section key={group.key} className="surface p-4"><h2 className="text-sm font-medium text-muted-foreground">Match: {group.key}</h2><div className="mt-3 grid gap-3 md:grid-cols-2">{group.prospects.map((prospect) => <div key={prospect.id} className="border border-border p-4"><Link to="/prospects/$id" params={{ id: prospect.id }} className="font-medium text-primary hover:underline">{prospect.name}</Link><div className="mt-3 flex flex-wrap gap-2">{group.prospects.filter((other) => other.id !== prospect.id).map((other) => <Button key={other.id} size="sm" variant="outline" disabled={busy} onClick={() => merge(prospect.id, other.id)}><Merge className="size-4" />Keep this; merge {other.name}</Button>)}</div></div>)}</div></section>)}</div>}
  </AppShell>;
}
