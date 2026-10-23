import { createFileRoute } from "@tanstack/react-router";
import { TeamHQ } from "@/components/team-hq";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "Team HQ — Rover" },
      { name: "description", content: "Your Rover sales team, account-wide missions, approvals, rules and notebooks." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Team HQ — Rover" },
      { property: "og:description", content: "Customize your Rover agent team." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TeamHQ,
});

