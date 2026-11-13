import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Lightbulb,
  RefreshCw,
  Sparkles,
  Star,
  Lock,
  Trash2,
  Mail,
  Linkedin,
  Clock3,
  CheckCircle2,
} from "lucide-react";
import { Locked, usePlan } from "@/components/plan-gate";
import { toggleStar } from "@/lib/agency.functions";
import { channelAllowed, OUTREACH_LIMITS } from "@/lib/plans";
import { toast } from "sonner";
import { format, formatDistanceToNow } from "date-fns";
import { AppShell, useMyContext } from "@/components/app-shell";
import { PriorityBadge, StatusBadge } from "@/components/data-bits";
import { AnalyzingOverlay, describeAnalysisError } from "@/components/analyze";
import {
  addNote,
  deleteNote,
  deleteProspect,
  getProspect,
  updateProspect,
} from "@/lib/prospects.functions";
import { ScoreReasons, EvidenceMeta, ClaimCheckNote } from "@/components/score-reasons";
import { analyzeProspect, regenerateOutreach, saveOutreach } from "@/lib/analysis.functions";
import { listProspectWorkflow, recordProspectActivity } from "@/lib/workflow.functions";
import { nextAction } from "@/lib/next-action";
import { RoverTeamTab } from "@/components/rover-team";
import { CHANNELS, STATUSES, type AnalysisReport } from "@/lib/prospectiq";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { CrmPanel } from "@/components/crm-panel";
import { ProspectFieldsManager } from "@/components/prospect-fields-manager";
import { AccountDenied, useAccountScope } from "@/lib/account-scope";
import { getReportBranding } from "@/lib/agency-clients.functions";
import { WatchProspect } from "@/components/work-desk";
import { CourtBadge, DraftActions, DraftOpenCheck } from "@/components/court-shared";
import { SenderIdentitySelect } from "@/components/sender-identity-select";
import { KnowledgeReceipt } from "@/components/knowledge-receipt";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/prospects/$id")({
  head: () => ({
    meta: [
      { title: "Prospect Report — Rover" },
      { name: "description", content: "Opportunity report, recommended services and outreach." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Prospect Report — Rover" },
      { property: "og:description", content: "Opportunity report, recommended services and outreach." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProspectDetail,
});

function ProspectDetail() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useMyContext();
  const [analyzing, setAnalyzing] = useState(false);
  const [note, setNote] = useState("");
  const [tab, setTab] = useState("overview");

  const acct = useAccountScope();
  const scope = acct.scope;
  const { data, isLoading, error: loadError } = useQuery({
    queryKey: ["prospect", id, acct.key],
    queryFn: () => getProspect({ data: { id, scope } }),
    enabled: acct.ready,
    retry: false,
  });
  const { data: workflow } = useQuery({ queryKey: ["workflow", id], queryFn: () => listProspectWorkflow({ data: { prospectId: id } }) });

  const prospect = data?.prospect;
  const analysis = data?.analyses?.[0];
  const report = analysis?.analysis_json as AnalysisReport | undefined;
  const { can, plan } = usePlan();
  const { data: reportBranding } = useQuery({
    queryKey: ["report-branding", acct.key],
    queryFn: () => getReportBranding({ data: { scope } }),
    enabled: acct.ready && can("agency_workflow"),
    staleTime: 60_000,
  });
  const remaining = Math.max((me?.usage?.analysis_limit ?? 10) - (me?.usage?.analyses_used ?? 0), 0);

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["prospect", id] }),
      queryClient.invalidateQueries({ queryKey: ["prospects"] }),
      queryClient.invalidateQueries({ queryKey: ["outreach"] }),
      queryClient.invalidateQueries({ queryKey: ["me"] }),
      queryClient.invalidateQueries({ queryKey: ["workflow", id] }),
      queryClient.invalidateQueries({ queryKey: ["action-center"] }),
    ]);
  }

  async function runAnalysis() {
    setAnalyzing(true);
    try {
      await analyzeProspect({ data: { prospect_id: id, scope } });
      await refresh();
      toast.success("Analysis ready");
    } catch (err) {
      const { title, description } = describeAnalysisError(err instanceof Error ? err.message : "");
      toast.error(title, { description });
    } finally {
      setAnalyzing(false);
    }
  }

  const statusMutation = useMutation({
    mutationFn: (status: string) => updateProspect({ data: { id, patch: { status }, scope } }),
    onSuccess: refresh,
    onError: () => toast.error("We couldn't update the status"),
  });
  async function logActivity(kind: "sent" | "reply" | "meeting" | "follow_up", channel?: string, dueAt?: string) {
    try {
       await recordProspectActivity({ data: { prospectId: id, kind, ...(channel ? { channel } : {}), dueAt: dueAt ? new Date(dueAt).toISOString() : null } });
      await refresh();
      toast.success(kind === "sent" ? "Marked as sent" : "Activity saved");
    } catch (e) {
      const msg = (e as Error).message ?? "";
      toast.error(msg.startsWith("CLAIMS_UNVERIFIED") ? msg.replace("CLAIMS_UNVERIFIED: ", "") : "Could not save activity");
    }
  }

  if (acct.denied || loadError) {
    return (
      <AppShell title="Prospect">
        {acct.denied ? <AccountDenied /> : <p role="alert" className="text-sm text-muted-foreground">This prospect isn't in the current account. Switch accounts from the account menu.</p>}
      </AppShell>
    );
  }
  if (isLoading || !prospect) {
    return (
      <AppShell title="Prospect">
        <div className="space-y-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Prospect workspace"
      subtitle={[prospect.industry, prospect.city, prospect.country].filter(Boolean).join(" · ")}
      actions={
        <>
          <Button
            variant="outline"
            size="icon"
            className="print:hidden"
            aria-label={prospect.starred ? "Unstar prospect" : "Star prospect"}
            onClick={async () => {
              if (!can("star_prospects")) {
                toast("Starring prospects is a Starter feature", {
                  action: { label: "Upgrade", onClick: () => navigate({ to: "/pricing" }) },
                });
                return;
              }
              await toggleStar({ data: { id, starred: !prospect.starred } });
              await refresh();
            }}
          >
            <Star className={prospect.starred ? "size-4 fill-warning text-warning" : "size-4"} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!can("pdf_export")) {
                toast("PDF export is a Starter feature", {
                  action: { label: "Upgrade", onClick: () => navigate({ to: "/pricing" }) },
                });
                return;
              }
              window.print();
            }}
            className="print:hidden"
          >
            {can("pdf_export") ? <Download className="size-4" /> : <Lock className="size-4" />} Export PDF
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" className="print:hidden">
                <RefreshCw className="size-4" /> {report ? "Re-analyze" : "Analyze"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Run a fresh analysis?</AlertDialogTitle>
                <AlertDialogDescription>
                   This uses 1 of your {remaining} remaining analyses and adds a new report to the history.
                  Nothing is charged if it fails.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={runAnalysis} disabled={remaining <= 0}>
                  Run analysis
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Delete prospect" className="print:hidden">
                <Trash2 className="size-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {prospect.business_name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This permanently removes the prospect, its report, outreach and notes.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={async () => {
                    await deleteProspect({ data: { id, scope } });
                    await queryClient.invalidateQueries({ queryKey: ["prospects"] });
                    toast.success("Prospect deleted");
                    navigate({ to: "/prospects" });
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      }
    >
      {analyzing && <AnalyzingOverlay businessName={prospect.business_name} />}

      {can("agency_workflow") && reportBranding && (reportBranding.logoUrl || reportBranding.name !== "Rover") && (
        <div
          className="mb-6 hidden items-center justify-between border-b-4 pb-4 print:flex"
          style={{ borderColor: reportBranding.color }}
        >
          {reportBranding.logoUrl ? (
            <img src={reportBranding.logoUrl} alt={`${reportBranding.name} logo`} className="h-10 object-contain" />
          ) : (
            <span />
          )}
          <span className="text-sm font-semibold" style={{ color: reportBranding.color }}>
            {reportBranding.name}
          </span>
        </div>
      )}

      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 print:hidden">
        <Link to="/prospects">
          <ArrowLeft className="size-4" /> All prospects
        </Link>
      </Button>

       <section className="border-b border-border pb-5">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={prospect.status} />
              <PriorityBadge priority={prospect.priority} />
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight">{prospect.business_name}</h2>
            {prospect.website && (
              <a
                href={prospect.website}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-1 inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
              >
                <Globe className="size-3.5" aria-hidden /> {prospect.website}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
             <p className="mt-2 text-sm text-muted-foreground">{[prospect.industry, prospect.city, prospect.country].filter(Boolean).join(" · ")}</p>
             {workflow?.lead && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
               <span className="font-medium">{[workflow.lead.first_name, workflow.lead.last_name].filter(Boolean).join(" ") || "Contact name unavailable"}</span>
               <span className="text-muted-foreground">{workflow.lead.title || "Role unavailable"}</span>
               {workflow.lead.linkedin_url && <a className="inline-flex items-center gap-1 text-primary hover:underline" href={workflow.lead.linkedin_url} target="_blank" rel="noreferrer"><Linkedin className="size-3.5" /> LinkedIn</a>}
             </div>}
          </div>

          <div className="flex items-center gap-6">
            <div className="print:hidden">
              <label className="mb-1.5 block text-xs text-muted-foreground" htmlFor="status">
                Status
              </label>
              <Select
                value={prospect.status}
                onValueChange={(v) => statusMutation.mutate(v)}
              >
                <SelectTrigger id="status" className="h-10 w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </section>

       <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
         <SummaryItem label="Opportunity" value={prospect.opportunity_score == null ? "Not analyzed" : `${prospect.opportunity_score} / 100 · ${prospect.priority ?? "Opportunity"}`} detail={report?.score_explanation || "Analyze to see why this company may be a fit."} />
         <SummaryItem label="Recommended service" value={prospect.recommended_service || "Not determined"} detail={report?.recommended_services?.[0]?.why || "Based on your services and available evidence."} />
         <SummaryItem label="Contact quality" value={workflow?.lead?.email ? workflow.lead.email_status === "verified" && !/^(info|hello|contact|sales|support)@/i.test(workflow.lead.email) ? "Verified direct email" : /^(info|hello|contact|sales|support)@/i.test(workflow.lead.email) ? "Generic company email" : "Public email · unverified" : "No email available"} detail={workflow?.lead?.email ? `${workflow.lead.email} · ${workflow.lead.source === "web" ? "Public web" : "Apollo"}${workflow.lead.email_status === "verified" ? " · Provider verified" : " · Verification not confirmed"}` : "Reveal or verify a contact in Discover."} />
         <SummaryItem label="Next action" value={nextAction(prospect, workflow?.activities ?? [])} detail={workflow?.activities?.find((a) => a.kind === "follow_up" && a.due_at)?.due_at ? `Follow-up ${format(new Date(workflow.activities.find((a) => a.kind === "follow_up" && a.due_at)?.due_at ?? ""), "d MMM yyyy")}` : "Keep this relationship moving."} />
       </div>

       <Tabs value={tab} onValueChange={setTab} className="mt-6">
         <TabsList className="w-full justify-start overflow-x-auto print:hidden">
           <TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="research">Research</TabsTrigger><TabsTrigger value="outreach">Outreach</TabsTrigger><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="team">Rover Team</TabsTrigger>
         </TabsList>
         <TabsContent value="overview" className="mt-0">
             {report && <section className="mt-5 border-b border-border pb-5">
             <h2 className="text-base font-semibold">Why this prospect matters</h2>
             <p className="mt-2 text-sm text-muted-foreground">{report.business_summary}</p>
             <ul className="mt-4 grid gap-2 md:grid-cols-2">
               {report.observations.slice(0, 5).map((o, i) => <li key={i} className="flex items-start gap-2 border-l-2 border-border py-1 pl-3 text-sm"><EvidenceBadge type={o.type === "observed" && !analysis?.website_fetched ? "unknown" : o.type} /><span>{o.text}{o.evidence && <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer text-primary">View evidence</summary>{o.evidence} · {o.confidence || "Confidence unavailable"} · Checked {analysis ? format(new Date(analysis.created_at), "d MMM yyyy") : "unknown"}{prospect.website && analysis?.website_fetched && <a href={prospect.website} target="_blank" rel="noreferrer" className="ml-1 underline">Source</a>}</details>}</span></li>)}
             </ul>
           </section>}
           {!report && <div className="mt-5 border border-border p-6"><h2 className="font-semibold">Ready for research</h2><p className="mt-1 text-sm text-muted-foreground">Analyze this company to review evidence and plan your approach.</p><Button className="mt-4" onClick={runAnalysis} disabled={remaining <= 0}><Sparkles className="size-4" /> Analyze · 1 credit</Button></div>}
             {report && <section className="mt-5"><h2 className="mb-3 font-semibold">Key opportunities</h2><div className="grid gap-3 md:grid-cols-3">{report.top_opportunities.slice(0, 3).map((o, i) => <div key={i} className="border border-border p-4"><EvidenceBadge type={o.evidence && analysis?.website_fetched ? "inferred" : "unknown"} /><h3 className="mt-2 font-semibold">{o.title}</h3><p className="mt-1 text-sm text-muted-foreground">{o.description}</p>{o.evidence && <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer text-primary">View evidence</summary>{o.evidence}</details>}</div>)}</div></section>}
           <div className="flex justify-end"><WatchProspect prospectId={prospect.id} /></div>
           <CrmPanel prospect={prospect} onChanged={refresh} />
           <section className="surface mt-5 p-4"><h2 className="mb-3 font-semibold">Tags & custom fields</h2><ProspectFieldsManager scope={scope} role={acct.account?.role ?? null} prospect={{ id: prospect.id, tags: prospect.tags, custom_fields: (prospect.custom_fields ?? {}) as Record<string, unknown> }} onChanged={refresh} /></section>
           {report && <div className="mt-5 flex flex-wrap gap-2 print:hidden"><Button onClick={() => setTab("outreach")}><Mail className="size-4" /> Review outreach</Button><Button variant="outline" onClick={() => setTab("research")}>Explore research</Button></div>}
         </TabsContent>
         <TabsContent value="research" className="mt-0">

      {!report ? (
        <div className="surface mt-5 flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <h3 className="text-base font-semibold">No report yet</h3>
          <p className="max-w-sm text-sm text-muted-foreground">
            Run an analysis to see opportunities, recommended services and ready-to-send outreach.
          </p>
          <Button className="mt-2" onClick={runAnalysis} disabled={remaining <= 0}>
            <Sparkles className="size-4" /> Analyze now
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4"><KnowledgeReceipt ids={(analysis as { used_knowledge?: string[] } | undefined)?.used_knowledge} /></div>
          <ReportBody report={report} websiteFetched={Boolean(analysis?.website_fetched)} />
        </>
      )}
         </TabsContent>
         <TabsContent value="outreach" className="mt-0">

      {report && (
        <OutreachPanel
          prospectId={id}
          messages={data?.outreach ?? []}
          onChanged={refresh}
          plan={plan}
          outreachUsed={(me?.usage as { outreach_used?: number } | undefined)?.outreach_used ?? 0}
           onSent={(channel) => logActivity("sent", channel)}
           onFollowUp={(dueAt) => logActivity("follow_up", undefined, dueAt)}
           contactEmail={workflow?.lead?.email ?? null}
        />
      )}
         {!report && <p className="mt-5 text-sm text-muted-foreground">Analyze this prospect before composing an evidence-backed message.</p>}
         </TabsContent>
         <TabsContent value="activity" className="mt-0">
           <section className="mt-5 border-b border-border pb-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Relationship timeline</h2><div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => logActivity("reply")}>Log reply</Button><Button variant="outline" size="sm" onClick={() => logActivity("meeting")}>Log meeting</Button></div></div>
             <ul className="mt-4 space-y-3 text-sm">{[
               ...(workflow?.activities ?? []).map((a) => ({ id: a.id, date: a.created_at, label: a.kind === "sent" ? `${a.channel || "Message"} marked as sent` : a.kind === "follow_up" ? `Follow-up scheduled${a.due_at ? ` · ${format(new Date(a.due_at), "d MMM yyyy")}` : ""}` : a.kind === "reply" ? "Reply received" : a.kind === "meeting" ? "Meeting booked" : "Stage updated" })),
               ...(data?.notes ?? []).map((n) => ({ id: n.id, date: n.created_at, label: `Note: ${n.content}` })),
               ...(data?.outreach ?? []).map((m) => ({ id: m.id, date: m.created_at, label: `${m.channel} draft generated or edited` })),
               ...(data?.analyses ?? []).map((a) => ({ id: a.id, date: a.created_at, label: "Website analysis completed" })),
               { id: prospect.id, date: prospect.created_at, label: "Prospect added" },
             ].sort((a, b) => b.date.localeCompare(a.date)).map((item) => <li key={item.id} className="flex gap-3"><Clock3 className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span><span className="font-medium">{item.label}</span><span className="ml-2 text-xs text-muted-foreground">{formatDistanceToNow(new Date(item.date), { addSuffix: true })}</span></span></li>)}</ul>
           </section>

      <section className="surface mt-5 p-6 print:hidden">
        <h2 className="text-base font-semibold">Your notes</h2>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Textarea
            aria-label="New note"
            placeholder="Add a private note about this prospect."
            className="min-h-11"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            className="h-11 shrink-0"
            disabled={!note.trim()}
            onClick={async () => {
              await addNote({ data: { prospect_id: id, content: note, scope } });
              setNote("");
              await queryClient.invalidateQueries({ queryKey: ["prospect", id] });
            }}
          >
            Add note
          </Button>
        </div>
        <ul className="mt-5 space-y-3">
          {(data?.notes ?? []).map((n) => (
            <li key={n.id} className="rounded-lg border border-border bg-secondary/50 p-4">
              <p className="text-sm whitespace-pre-wrap">{n.content}</p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                </span>
                 <Button variant="ghost" size="sm"
                   className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={async () => {
                    await deleteNote({ data: { id: n.id, scope } });
                    await queryClient.invalidateQueries({ queryKey: ["prospect", id] });
                  }}
                >
                  Delete
                 </Button>
              </div>
            </li>
          ))}
          {(data?.notes ?? []).length === 0 && (
            <li className="text-sm text-muted-foreground">No notes yet.</li>
          )}
        </ul>
      </section>
         </TabsContent>
         <TabsContent value="team" className="mt-0">
           <RoverTeamTab prospectId={id} businessName={prospect.business_name} />
         </TabsContent>
       </Tabs>

      {analysis && (
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Report generated {format(new Date(analysis.created_at), "d MMM yyyy, HH:mm")}
          {can("agency_workflow") && reportBranding?.name && reportBranding.name !== "Rover"
            ? ` · Prepared by ${reportBranding.name}`
            : " · Powered by Rover"}
        </p>
      )}
    </AppShell>
  );
}

function ReportBody({
  report,
  websiteFetched,
}: {
  report: AnalysisReport;
  websiteFetched: boolean;
}) {
  const { can } = usePlan();
  const showEvidence = can("advanced_report");
  const sections = [
    { key: "website", label: "Website", data: report.website_analysis },
    { key: "social", label: "Social", data: report.social_analysis },
    { key: "branding", label: "Branding", data: report.branding_analysis },
    { key: "marketing", label: "Marketing", data: report.marketing_analysis },
  ];

  return (
    <>
      <section className="surface mt-5 p-6">
        <h2 className="text-base font-semibold">Executive summary</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {report.executive_summary}
        </p>
        {report.score_explanation && (
          <Locked feature="advanced_report" className="mt-3">
            <p className="mt-3 rounded-lg bg-secondary p-4 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Why this score: </span>
              {report.score_explanation}
            </p>
          </Locked>
        )}
        {(report as any).score_breakdown && <ScoreReasons breakdown={(report as any).score_breakdown} evidence={(report as any).evidence_items ?? []} />}
        {!websiteFetched && (
          <p className="mt-3 text-xs text-warning">
            The website could not be read, so parts of this report are based on limited information.
          </p>
        )}
      </section>

      <section className="mt-5">
        <h2 className="mb-3 text-base font-semibold">Top opportunities</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {report.top_opportunities.slice(0, 3).map((o, i) => (
            <article key={i} className="surface p-5">
              <span className="text-xs font-semibold text-primary">#{i + 1}</span>
              <h3 className="mt-1 font-semibold">{o.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{o.description}</p>
              <dl className="mt-4 space-y-1 text-xs text-muted-foreground">
                <div>
                  <dt className="inline font-medium text-foreground">Impact: </dt>
                  <dd className="inline">{o.impact}</dd>
                </div>
                <div>
                  <dt className="inline font-medium text-foreground">Service: </dt>
                  <dd className="inline">{o.suggested_service}</dd>
                </div>
                {o.evidence && showEvidence && (
                  <div>
                    <dt className="inline font-medium text-foreground">Evidence: </dt>
                    <dd className="inline">{o.evidence}</dd>
                  </div>
                )}
              </dl>
            </article>
          ))}
        </div>
      </section>

      <Locked feature="full_report" className="mt-5">
      <section className="surface mt-5 p-6">
        <h2 className="text-base font-semibold">Digital presence</h2>
        <Tabs defaultValue="website" className="mt-4">
          <TabsList>
            {sections.map((s) => (
              <TabsTrigger key={s.key} value={s.key}>
                {s.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {sections.map((s) => (
            <TabsContent key={s.key} value={s.key} className="pt-5">
              <div className="flex items-center gap-4">
                <Progress value={s.data?.score ?? 0} className="h-2" />
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {s.data?.score ?? 0}/100
                </span>
              </div>
              <div className="mt-5 grid gap-5 md:grid-cols-3">
                <List title="Strengths" items={s.data?.strengths ?? []} tone="text-success" />
                <List title="Issues" items={s.data?.issues ?? []} tone="text-destructive" />
                <List title="Opportunities" items={s.data?.opportunities ?? []} tone="text-primary" />
              </div>
              {s.data?.evidence && showEvidence && (
                <p className="mt-4 text-xs text-muted-foreground">Basis: {s.data.evidence}</p>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </section>

      <section className="mt-5">
        <h2 className="mb-3 text-base font-semibold">What you should pitch</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {report.recommended_services.slice(0, 3).map((s, i) => (
            <article key={i} className="surface p-5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold">{s.service}</h3>
                <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground tabular-nums">
                  {s.match}% match
                </span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{s.why}</p>
              {s.deliverables?.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                  {s.deliverables.map((d) => (
                    <li key={d} className="flex gap-2">
                      <span className="mt-2 size-1 shrink-0 rounded-full bg-primary" aria-hidden />
                      {d}
                    </li>
                  ))}
                </ul>
              )}
              {s.pitch_angle && (
                <p className="mt-3 rounded-lg bg-secondary p-3 text-sm">{s.pitch_angle}</p>
              )}
              {s.outside_user_services && (
                <p className="mt-2 text-xs text-warning">Outside the services you listed.</p>
              )}
            </article>
          ))}
        </div>
        {report.recommended_services.length === 0 && (
          <p className="surface p-5 text-sm text-muted-foreground">None of your confirmed offers fit this prospect. Add or confirm offers in Settings → Offers.</p>
        )}
        {(report.ideas_outside_offers?.length ?? 0) > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">Ideas outside your offers (not recommended): {report.ideas_outside_offers!.join(", ")}</p>
        )}
      </section>
      </Locked>

      <Locked feature="advanced_report" className="mt-5">
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="surface p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Lightbulb className="size-4 text-warning" aria-hidden /> Quick wins
          </h2>
          <ul className="mt-4 space-y-3">
            {report.quick_wins.map((w, i) => (
              <li key={i} className="rounded-lg border border-border p-4">
                <p className="text-sm font-medium">{w.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Impact: {w.impact} · Effort: {w.difficulty}
                </p>
              </li>
            ))}
            {report.quick_wins.length === 0 && (
              <li className="text-sm text-muted-foreground">None identified.</li>
            )}
          </ul>
        </section>

        <section className="surface p-6">
          <h2 className="text-base font-semibold">Sales talking points</h2>
          <ul className="mt-4 space-y-3">
            {report.sales_angles.map((a, i) => (
              <li key={i} className="rounded-lg border border-border p-4">
                <p className="text-sm font-medium">{a.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">“{a.script}”</p>
              </li>
            ))}
            {report.sales_angles.length === 0 && (
              <li className="text-sm text-muted-foreground">None identified.</li>
            )}
          </ul>
        </section>
      </div>

      </Locked>

      {report.observations?.length > 0 && (
        <Locked feature="full_report" className="mt-5">
        <section className="surface mt-5 p-6">
          <h2 className="text-base font-semibold">What we observed</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {report.observations.map((o, i) => (
              <li key={i} className="flex gap-2 text-sm text-muted-foreground">
                <span className="mt-1 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
                  {o.type}
                </span>
                <span>{o.text}{(report as any).evidence_items?.[i] && <EvidenceMeta item={(report as any).evidence_items[i]} />}</span>
              </li>
            ))}
          </ul>
        </section>
        </Locked>
      )}
    </>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  return (
    <div>
      <h4 className={`text-sm font-semibold ${tone}`}>{title}</h4>
      <ul className="mt-2 space-y-1.5">
        {items.length === 0 && <li className="text-sm text-muted-foreground">None noted.</li>}
        {items.map((it, i) => (
          <li key={i} className="text-sm text-muted-foreground">
            {it}
          </li>
        ))}
      </ul>
    </div>
  );
}

function OutreachPanel({
  prospectId,
  messages,
  onChanged,
  plan,
  outreachUsed,
  onSent,
  onFollowUp,
  contactEmail,
}: {
  prospectId: string;
  messages: { id: string; channel: string; content: string; used_knowledge?: string[]; sender_identity_id: string | null }[];
  onChanged: () => Promise<void>;
  plan: string;
  outreachUsed: number;
  onSent: (channel: string) => Promise<void>;
  onFollowUp: (dueAt: string) => Promise<void>;
  contactEmail: string | null;
}) {
  const outreachLimit = OUTREACH_LIMITS[plan];
  const { scope } = useAccountScope();
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [followDate, setFollowDate] = useState("");

  async function regen(channel: string, adjustment?: string) {
    setBusy(channel);
    try {
      await regenerateOutreach({
        data: adjustment
          ? { prospect_id: prospectId, channel, adjustment, scope }
          : { prospect_id: prospectId, channel, scope },
      });
      await onChanged();
       setDrafts((old) => { const next = { ...old }; delete next[channel]; return next; });
      toast.success("Message updated");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("OUTREACH_LIMIT")) {
        toast.error("You've used this month's outreach rewrites", {
          description: "Upgrade to Pro for unlimited outreach generation.",
        });
      } else if (msg.includes("UPGRADE_REQUIRED")) {
        toast.error("This channel is available on Starter and above");
      } else {
        toast.error("We couldn't rewrite that message", { description: "Please try again." });
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="surface mt-5 p-6">
      <h2 className="text-base font-semibold">Outreach composer</h2>
      <p className="mt-1 text-sm text-muted-foreground">
         Review and edit before contacting anyone. Rover does not send messages for you.
        {outreachLimit != null && (
          <span className="ml-1">
            · {Math.max(outreachLimit - outreachUsed, 0)} of {outreachLimit} rewrites left this month
          </span>
        )}
      </p>
      <Tabs defaultValue="email" className="mt-4">
        <TabsList className="flex-wrap">
          {CHANNELS.map((c) => (
            <TabsTrigger key={c.key} value={c.key} className="gap-1.5">
              {!channelAllowed(plan, c.key) && <Lock className="size-3" aria-hidden />}
              {c.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {CHANNELS.map((c) => {
          const message = messages.find((m) => m.channel === c.key);
          if (!channelAllowed(plan, c.key)) {
            return (
              <TabsContent key={c.key} value={c.key} className="pt-5">
                <Locked
                  feature="all_channels"
                  teaser={
                    <pre className="rounded-lg border border-border bg-secondary/50 p-4 font-sans text-sm whitespace-pre-wrap">
                      {`Hi there,\n\nI came across your business and noticed a few quick wins that could bring in more customers this month. Would you be open to a short chat?\n\nBest,`}
                    </pre>
                  }
                >
                  <span />
                </Locked>
              </TabsContent>
            );
          }
          return (
            <TabsContent key={c.key} value={c.key} className="pt-5">
               <div className="mb-3 text-xs text-muted-foreground">Recipient: {contactEmail ?? "No email on record — verify in Discover"}</div>
               <Textarea aria-label={`${c.label} message`} className="min-h-48 font-sans text-sm" value={drafts[c.key] ?? message?.content ?? ""} onChange={(e) => setDrafts((old) => ({ ...old, [c.key]: e.target.value }))} placeholder="Generate a message for this channel" />
               <ClaimCheckNote check={(message as any)?.verification} />
               {message && <DraftOpenCheck prospectId={prospectId} channel={c.key} body={message.content}/>}
               <CourtBadge prospectId={prospectId} channel={c.key}/>
               {message && <SenderIdentitySelect draftId={message.id} channel={c.key} currentIdentityId={message.sender_identity_id} onChanged={onChanged} />}
               {message && <div className="mt-2"><KnowledgeReceipt ids={message.used_knowledge} /></div>}
               {message && <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer text-primary">Research used</summary>Based on the prospect report available when this draft was generated. Review observed and inferred findings in the Research tab before sending.</details>}
              <div className="mt-4 flex flex-wrap gap-2 print:hidden">
                 <Button size="sm" disabled={!((drafts[c.key] ?? message?.content ?? "").trim())} onClick={async () => { try { await saveOutreach({ data: { prospect_id: prospectId, channel: c.key, content: drafts[c.key] ?? message?.content ?? "", scope } }); await onChanged(); toast.success("Draft saved"); } catch { toast.error("Could not save draft"); } }}>Save draft</Button>
                <DraftActions prospectId={prospectId} channel={c.key} body={drafts[c.key] ?? message?.content ?? ""} beforeCheck={async()=>{const body=drafts[c.key] ?? message?.content ?? "";if(body!==message?.content){await saveOutreach({data:{prospect_id:prospectId,channel:c.key,content:body}});await onChanged();}}} onSent={()=>onSent(c.key)}/>
                <Button size="sm" variant="outline" disabled={busy === c.key} onClick={() => regen(c.key)}>
                  <RefreshCw className="size-3.5" /> {busy === c.key ? "Writing…" : "Regenerate"}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy === c.key} onClick={() => regen(c.key, "Make it shorter")}>
                  Shorter
                </Button>
                <Button size="sm" variant="ghost" disabled={busy === c.key} onClick={() => regen(c.key, "Make it more professional")}>
                  More professional
                </Button>
                <Button size="sm" variant="ghost" disabled={busy === c.key} onClick={() => regen(c.key, "Make it more casual")}>
                  More casual
                </Button>
              </div>
               <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4 print:hidden"><label className="text-xs text-muted-foreground" htmlFor={`follow-${c.key}`}>Follow-up date</label><input id={`follow-${c.key}`} type="date" min={new Date().toISOString().slice(0, 10)} value={followDate} onChange={(e) => setFollowDate(e.target.value)} className="rounded border border-input bg-background px-2 py-1 text-sm" /><Button size="sm" variant="outline" disabled={!followDate} onClick={async () => { await onFollowUp(followDate); setFollowDate(""); }}>Schedule reminder</Button></div>
            </TabsContent>
          );
        })}
      </Tabs>
    </section>
  );
}

function EvidenceBadge({ type }: { type: string }) {
  const status = ["observed", "inferred", "unknown"].includes(type?.toLowerCase()) ? type.toLowerCase() : "unknown";
  return <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${status === "observed" ? "border-success/30 bg-success/10 text-success" : status === "inferred" ? "border-warning/30 bg-warning/10 text-warning" : "border-border bg-secondary text-muted-foreground"}`}>{status}</span>;
}

function SummaryItem({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="border-l-2 border-primary bg-secondary/40 p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 text-sm font-semibold leading-snug">{value}</p><p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground" title={detail}>{detail}</p></div>;
}
