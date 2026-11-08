import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { listWorkspacePeople } from "@/lib/profiles.functions";

export type Person = Awaited<ReturnType<typeof listWorkspacePeople>>[number];

/** The one people source for chat, tasks, docs and pickers: display name, avatar, title, timezone and status. */
export function useWorkspacePeople(orgId: string | undefined) {
  const query = useQuery({
    queryKey: ["workspace-people", orgId],
    queryFn: () => listWorkspacePeople({ data: { orgId: orgId! } }),
    enabled: Boolean(orgId),
    staleTime: 5 * 60_000, // signed avatar URLs last 10 minutes
    refetchInterval: 8 * 60_000,
  });
  const byId = useMemo(() => new Map((query.data ?? []).map(p => [p.id, p])), [query.data]);
  return { people: query.data ?? [], byId, isPending: query.isPending, refetch: query.refetch };
}
