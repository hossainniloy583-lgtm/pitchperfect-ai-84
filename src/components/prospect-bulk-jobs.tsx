import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cancelProspectBulkJob, listProspectBulkJobs } from "@/lib/prospect-bulk.functions";
import type { ScopeInput } from "@/lib/rover-scope";

const LABELS = { analyze: "Analyze", assign: "Assign", tag: "Add tags", stage: "Change stage", move: "Move account", delete: "Delete" };

export function ProspectBulkJobs({ scope }: { scope: ScopeInput }) {
  const queryClient = useQueryClient();
  const { data: jobs } = useQuery({
    queryKey: ["prospect-bulk-jobs", scope], queryFn: () => listProspectBulkJobs({ data: { scope } }),
    refetchInterval: (query) => query.state.data?.some((job) => ["queued", "running"].includes(job.status)) ? 3000 : false,
  });
  if (!jobs?.length) return null;
  async function cancel(id: string) {
    try {
      await cancelProspectBulkJob({ data: { id, scope } });
      await queryClient.invalidateQueries({ queryKey: ["prospect-bulk-jobs"] });
      toast.success("Cancellation requested; finished items stay unchanged.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not cancel this job."); }
  }
  return <section aria-label="Background bulk jobs" className="surface mb-4 space-y-3 p-4">
    <h2 className="text-sm font-semibold">Background jobs</h2>
    {jobs.slice(0, 4).map((job) => <div key={job.id} className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium">{LABELS[job.kind]} · {job.status}</span>
        <span className="text-muted-foreground">{job.processed}/{job.total} processed · {job.succeeded} succeeded · {job.failed} failed</span>
        {["queued", "running"].includes(job.status) && job.user_id && <Button variant="ghost" size="sm" className="h-7" onClick={() => cancel(job.id)}><X className="size-3" />Cancel</Button>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={`${LABELS[job.kind]} progress`} aria-valuenow={job.total ? Math.round(job.processed * 100 / job.total) : 0} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-primary transition-[width]" style={{ width: `${job.total ? Math.min(100, job.processed * 100 / job.total) : 0}%` }} /></div>
    </div>)}
  </section>;
}
