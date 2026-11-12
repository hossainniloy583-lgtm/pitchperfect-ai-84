import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/$")({
  server: { handlers: { GET: async ({ request, params }) => {
    const { handleOrgApiRequest } = await import("@/lib/org-api.server");
    return handleOrgApiRequest(request, params._splat ?? "");
  } } },
});
