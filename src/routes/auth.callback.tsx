import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Logo } from "@/components/brand";
import { completeSignInPolicy } from "@/lib/security.functions";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Signing you in — Rover" },
      { name: "description", content: "Completing your Rover sign-in." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Signing you in — Rover" },
      { property: "og:description", content: "Completing your Rover sign-in." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CallbackPage,
});

function CallbackPage() {
  const navigate = useNavigate();

  useEffect(() => {
    let done = false;
    const go = (to: "/dashboard" | "/login") => {
      if (done) return;
      done = true;
      navigate({ to, replace: true });
    };
    const finish = async () => {
      const policy = await completeSignInPolicy();
      if (!policy.allowed) { await supabase.auth.signOut(); go("/login"); return; }
      go("/dashboard");
    };

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) void finish();
    });

    let tries = 0;
    const timer = window.setInterval(async () => {
      tries += 1;
      const { data } = await supabase.auth.getSession();
      if (data.session) await finish();
      else if (tries > 20) go("/login");
    }, 500);

    return () => {
      window.clearInterval(timer);
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4 text-center">
        <Logo />
        <p className="text-sm text-muted-foreground">Signing you in…</p>
      </div>
    </main>
  );
}
