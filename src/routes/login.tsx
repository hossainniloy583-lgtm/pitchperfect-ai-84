import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleButton } from "@/components/google-button";
import { MicrosoftButton } from "@/components/microsoft-button";
import { getHostAgencyBranding } from "@/lib/agency-domains.functions";
import { completeSignInPolicy } from "@/lib/security.functions";

export const Route = createFileRoute("/login")({
  loader: () => getHostAgencyBranding({ data: {} }),
  head: () => ({
    meta: [
      { title: "Sign in — Rover" },
      { name: "description", content: "Sign in to your Rover prospecting workspace." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Sign in — Rover" },
      { property: "og:description", content: "Sign in to your Rover workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const hostBranding = Route.useLoaderData();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function finishSignIn() {
    const policy = await completeSignInPolicy();
    if (!policy.allowed) {
      await supabase.auth.signOut();
      setLoading(false);
      toast.error(policy.reason ?? "Your organization requires SSO sign-in.");
      return;
    }
    toast.success("Welcome back");
    navigate({ to: "/dashboard" });
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) void finishSignIn();
    });
  }, [navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      toast.error("We couldn't sign you in", { description: "Check your email and password." });
      return;
    }
    await finishSignIn();
  }

  return (
    <AuthShell
      branding={hostBranding}
      title="Sign in"
      subtitle="Pick up where you left off with your prospects."
      footer={
        <span className="text-muted-foreground">
          New here?{" "}
          <Link to="/signup" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </span>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            className="h-11"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link to="/forgot-password" className="text-xs text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            className="h-11"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button type="submit" className="h-11 w-full" disabled={loading}>
          {loading ? "Signing in…" : "Sign In"}
        </Button>
      </form>
      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs text-muted-foreground">or</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="space-y-3"><GoogleButton /><MicrosoftButton /></div>
    </AuthShell>
  );
}
