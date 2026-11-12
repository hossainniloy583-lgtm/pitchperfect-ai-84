import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { completeSignInPolicy } from "@/lib/security.functions";

export function MicrosoftButton() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  async function signIn() {
    setLoading(true);
    const result = await lovable.auth.signInWithOAuth("microsoft", { redirect_uri: `${window.location.origin}/auth/callback` });
    if (result.error) { setLoading(false); toast.error("Microsoft sign-in didn't work", { description: "Please try again." }); return; }
    if (result.redirected) return;
    const policy = await completeSignInPolicy();
    if (!policy.allowed) { await supabase.auth.signOut(); setLoading(false); toast.error(policy.reason); return; }
    navigate({ to: "/dashboard" });
  }
  return <Button type="button" variant="outline" className="h-11 w-full" onClick={signIn} disabled={loading}>
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="currentColor" d="M3 3h8.5v8.5H3zM12.5 3H21v8.5h-8.5zM3 12.5h8.5V21H3zM12.5 12.5H21V21h-8.5z" /></svg>
    {loading ? "Connecting…" : "Continue with Microsoft"}
  </Button>;
}
