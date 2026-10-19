import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { acceptWorkspaceInvite } from "@/lib/workspaces.functions";
export const Route = createFileRoute("/join")({
  head: () => ({
    meta: [
      { title: "Join a Workspace — Rover" },
      { name: "description", content: "Accept your secure Rover workspace invitation." },
      { property: "og:title", content: "Join a Workspace — Rover" },
      { property: "og:description", content: "Join your team or client workspace on Rover." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: JoinPage,
});
function JoinPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const raw = window.location.hash.slice(1);
    if (/^[0-9a-f]{64}$/.test(raw)) {
      setToken(raw);
      window.sessionStorage.setItem("rover-pending-invite", raw);
      window.history.replaceState(null, "", "/join");
    } else setToken(window.sessionStorage.getItem("rover-pending-invite") ?? "");
    supabase.auth.getUser().then(({ data }) => {
      setSignedIn(Boolean(data.user));
      setReady(true);
    });
  }, []);
  return (
    <AuthShell title="Join your workspace" subtitle="Invitation links are valid for seven days.">
      {!ready ? (
        <p>Checking invitation…</p>
      ) : !token ? (
        <p role="alert" className="text-sm text-destructive">
          Invitation link is missing. Ask your workspace admin for a new link.
        </p>
      ) : !signedIn ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Sign in with the invited email address, then return here to join.
          </p>
          <Button asChild className="w-full">
            <Link to="/login">Sign in</Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link to="/signup">Create account</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Your email must match the invitation and be verified.
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button
            disabled={busy}
            className="w-full"
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const r = await acceptWorkspaceInvite({ data: { token } });
                window.sessionStorage.removeItem("rover-pending-invite");
                await qc.invalidateQueries({ queryKey: ["workspace-orgs"] });
                await navigate({ to: "/workspace", search: { org: r.orgId } });
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not accept invitation.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Joining…" : "Accept invitation"}
          </Button>
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              window.sessionStorage.removeItem("rover-pending-invite");
              navigate({ to: "/dashboard" });
            }}
          >
            Not now
          </Button>
        </div>
      )}
    </AuthShell>
  );
}
