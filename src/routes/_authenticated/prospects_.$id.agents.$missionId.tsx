import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { MissionRoom } from "@/components/rover-team";

export const Route = createFileRoute("/_authenticated/prospects_/$id/agents/$missionId")({
  head: () => ({
    meta: [
      { title: "Rover Team mission — Rover" },
      { name: "description", content: "Your Rover Team of AI agents researching, verifying and writing outreach for this prospect." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Rover Team mission — Rover" },
      { property: "og:description", content: "A live agent room for one prospect mission." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MissionPage,
});

function MissionPage() {
  const { id, missionId } = Route.useParams();
  return (
    <AppShell title="Rover Team" subtitle="Live mission room">
      <MissionRoom key={missionId} prospectId={id} missionId={missionId} />
    </AppShell>
  );
}
