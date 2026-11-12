import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { readPublicReport } from "@/lib/client-reports.functions";
import { ClientReportView } from "@/components/client-report-view";
const report = (token: string) => queryOptions({ queryKey: ["public-report", token], queryFn: () => readPublicReport({ data: { token } }), staleTime: 0 });
export const Route = createFileRoute("/report/$token")({
  loader: ({ params, context }) => context.queryClient.fetchQuery(report(params.token)),
  head: () => ({ meta: [{ title: "Shared client report — Rover" }, { name: "description", content: "A staff-shared, read-only client report snapshot." }, { property: "og:title", content: "Shared client report — Rover" }, { property: "og:description", content: "A staff-shared, read-only client report snapshot." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex,nofollow,noarchive" }] }),
  component: SharedReport,
});
function SharedReport() {
  const { token } = Route.useParams(); const { data } = useSuspenseQuery(report(token));
  return <main className="app-theme min-h-screen bg-background px-5 py-10 text-foreground"><div className="mx-auto max-w-3xl"><h1 className="mb-5 text-2xl font-semibold">Shared client report</h1>{data ? <ClientReportView report={data} branding={data.branding} /> : <p>This report link has expired or been revoked.</p>}</div></main>;
}