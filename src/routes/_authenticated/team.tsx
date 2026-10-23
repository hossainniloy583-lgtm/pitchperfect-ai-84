import { createFileRoute } from "@tanstack/react-router";
import { TeamHQ } from "@/components/team-hq";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "Team HQ — Rover" },
      { name: "description", content: "Your Rover sales team, missions, routines, playbooks, custom agents, Telegram channels, daily briefs and approvals." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Team HQ — Rover" },
      { property: "og:description", content: "Coordinate your Rover sales team with safe routines, playbooks, Telegram and daily briefs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TeamHQ,
});

