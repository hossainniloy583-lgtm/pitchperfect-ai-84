import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/api-docs")({
  head: () => ({ meta: [
    { title: "Organization API Docs — Rover" }, { name: "description", content: "Read-only organization API and signed webhook reference." }, { name: "robots", content: "noindex" },
    { property: "og:title", content: "Organization API Docs — Rover" }, { property: "og:description", content: "Read-only organization API and signed webhook reference." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: ApiDocsPage,
});

function ApiDocsPage() {
  return <AppShell title="Organization API" subtitle="Version 1 · read-only · IDs and operational data">
    <div className="max-w-3xl space-y-6 text-sm leading-6">
      <section className="surface space-y-3 p-5"><h2 className="text-base font-semibold">Authentication</h2><p>Create a key under Developer → API keys. It is shown once. Send it as a bearer token; every key is organization-bound, optionally client-bound, limited to 60 requests per minute, and can expire or be revoked.</p><pre className="overflow-x-auto rounded bg-secondary p-4 text-xs"><code>{`curl https://pitchperfect-ai-84.lovable.app/api/v1/clients \\\n  -H "Authorization: Bearer YOUR_API_KEY"`}</code></pre><p className="text-muted-foreground">The same routes are available under <code>/api/public/v1/</code> for published-site access. Authentication and row filtering are identical.</p></section>
      <section className="surface space-y-3 p-5"><h2 className="text-base font-semibold">Resources</h2><ul className="list-disc space-y-2 pl-5"><li><code>GET /api/v1/clients</code> — client ID, name, status and service target.</li><li><code>GET /api/v1/prospects</code> — prospect ID, business, website, stage and creation time.</li><li><code>GET /api/v1/deals</code> — deal ID, title, value, outcome and prospect ID.</li><li><code>GET /api/v1/reports</code> — report ID, period and sharing timestamps.</li></ul><p>Use <code>?limit=1…100</code>. A client-restricted key always filters to its assigned client. Keys cannot read personal data or another organization.</p></section>
      <section className="surface space-y-3 p-5"><h2 className="text-base font-semibold">Signed webhooks</h2><p>Events: <code>client.created</code>, <code>approval.decided</code>, <code>report.shared</code>, <code>meeting.booked</code>, <code>hubspot.sync.finished</code>.</p><p>Verify <code>X-Rover-Signature</code> as hex HMAC-SHA256 of <code>{"${X-Rover-Timestamp}.${rawBody}"}</code> using the signing secret shown at setup. Reject old timestamps. Each delivery also carries event and delivery IDs.</p><pre className="overflow-x-auto rounded bg-secondary p-4 text-xs"><code>{`sha256=HMAC_SHA256(secret, timestamp + "." + rawBody)`}</code></pre><p>Payloads contain only event/org/client/target IDs, timestamps and numeric counts. Failed deliveries retry after 1, 5 and 15 minutes. Five consecutive failures disable an endpoint. Delivery logs retain status codes and bounded error codes, never response bodies.</p></section>
      <Button asChild><Link to="/developer">Manage API access</Link></Button>
    </div>
  </AppShell>;
}
