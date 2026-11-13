import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useMyContext } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COUNTRIES, INDUSTRIES, isValidUrl, normalizeUrl } from "@/lib/prospectiq";
import { createProspect } from "@/lib/prospects.functions";
import { analyzeProspect } from "@/lib/analysis.functions";
import { useAccountScope } from "@/lib/account-scope";
import { AnalyzingOverlay, describeAnalysisError } from "@/components/analyze";
import { findProspectDuplicates } from "@/lib/prospect-duplicates.functions";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/prospects/new")({
  head: () => ({
    meta: [
      { title: "Analyze a Prospect — Rover" },
      {
        name: "description",
        content: "Add a business and let Rover audit its digital presence.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Analyze a Prospect — Rover" },
      { property: "og:description", content: "Add a business and generate an opportunity report." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewProspect,
});

function NewProspect() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useMyContext();
  const acct = useAccountScope();
  const { scope } = acct;
  const [form, setForm] = useState({
    business_name: "",
    industry: "",
    country: "",
    city: "",
    website: "",
    instagram: "",
    facebook: "",
    linkedin: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [duplicates, setDuplicates] = useState<{ id: string; business_name: string }[]>([]);
  const [pendingAnalysis, setPendingAnalysis] = useState(false);

  const used = me?.usage?.analyses_used ?? 0;
  const limit = me?.usage?.analysis_limit ?? 3;
  const remaining = Math.max(limit - used, 0);

  function set(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(runAnalysis: boolean, duplicateAction?: "merge" | "create"): Promise<void> {
    if (!form.business_name.trim()) {
      toast.error("Business name is required");
      return;
    }
    if (!form.industry) {
      toast.error("Pick an industry");
      return;
    }
    for (const key of ["website", "instagram", "facebook", "linkedin"] as const) {
      if (!isValidUrl(form[key])) {
        toast.error(`That ${key} link doesn't look valid`);
        return;
      }
    }
    if (runAnalysis && remaining <= 0) {
      toast.error("You're out of analyses", {
        description: "Upgrade your plan to analyze more prospects.",
      });
      return;
    }

    setBusy(true);
    let prospectId: string;
    try {
      if (!duplicateAction) {
        const matches = await findProspectDuplicates({ data: { business_name: form.business_name, website: form.website, city: form.city, scope } });
        if (matches.length) { setDuplicates(matches); setPendingAnalysis(runAnalysis); setBusy(false); return; }
      }
      const row = await createProspect({
        data: {
          business_name: form.business_name,
          industry: form.industry,
          country: form.country,
          city: form.city,
          website: form.website ? normalizeUrl(form.website) : "",
          instagram: form.instagram ? normalizeUrl(form.instagram) : "",
          facebook: form.facebook ? normalizeUrl(form.facebook) : "",
          linkedin: form.linkedin ? normalizeUrl(form.linkedin) : "",
          notes: form.notes,
          duplicateAction,
          scope,
        },
      });
      prospectId = row.id;
    } catch (cause) {
      setBusy(false);
      toast.error("We couldn't save this prospect", { description: cause instanceof Error ? cause.message : "Please try again." });
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["prospects"] });

    if (!runAnalysis) {
      toast.success("Prospect saved");
      navigate({ to: "/prospects/$id", params: { id: prospectId } });
      return;
    }

    setAnalyzing(true);
    try {
      await analyzeProspect({ data: { prospect_id: prospectId, scope } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["prospects"] }),
        queryClient.invalidateQueries({ queryKey: ["me"] }),
      ]);
      toast.success("Analysis ready");
    } catch (err) {
      const { title, description } = describeAnalysisError(
        err instanceof Error ? err.message : "",
      );
      toast.error(title, { description });
    } finally {
      setAnalyzing(false);
      setBusy(false);
      navigate({ to: "/prospects/$id", params: { id: prospectId } });
    }
  }

  return (
    <AppShell
      title="Analyze a prospect"
      subtitle={`${remaining} of ${limit} analyses left this month`}
    >
      {analyzing && <AnalyzingOverlay businessName={form.business_name} />}

      <form
        className="grid gap-5 lg:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(true);
        }}
      >
        <div className="space-y-5 lg:col-span-2">
          <section className="surface p-6">
            <h2 className="text-base font-semibold">Business details</h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="business_name">Business name *</Label>
                <Input
                  id="business_name"
                  className="h-11"
                  placeholder="Fika Cafe"
                  value={form.business_name}
                  onChange={(e) => set("business_name", e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="industry">Industry *</Label>
                <Select value={form.industry} onValueChange={(v) => set("industry", v)}>
                  <SelectTrigger id="industry" className="h-11 w-full">
                    <SelectValue placeholder="Select industry" />
                  </SelectTrigger>
                  <SelectContent>
                    {INDUSTRIES.map((i) => (
                      <SelectItem key={i} value={i}>
                        {i}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="country">Country</Label>
                <Select value={form.country} onValueChange={(v) => set("country", v)}>
                  <SelectTrigger id="country" className="h-11 w-full">
                    <SelectValue placeholder="Select country" />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="city">City</Label>
                <Input
                  id="city"
                  className="h-11"
                  placeholder="Dhaka"
                  value={form.city}
                  onChange={(e) => set("city", e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="surface p-6">
            <h2 className="text-base font-semibold">Digital presence</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              We read the website directly. Social links are recorded, but not fetched — the report
              will say so.
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="website">Website</Label>
                <Input
                  id="website"
                  className="h-11"
                  placeholder="fikacafe.com"
                  value={form.website}
                  onChange={(e) => set("website", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="instagram">Instagram</Label>
                <Input
                  id="instagram"
                  className="h-11"
                  placeholder="instagram.com/fikacafe"
                  value={form.instagram}
                  onChange={(e) => set("instagram", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="facebook">Facebook</Label>
                <Input
                  id="facebook"
                  className="h-11"
                  value={form.facebook}
                  onChange={(e) => set("facebook", e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="linkedin">LinkedIn</Label>
                <Input
                  id="linkedin"
                  className="h-11"
                  value={form.linkedin}
                  onChange={(e) => set("linkedin", e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="surface p-6">
            <Label htmlFor="notes" className="text-base font-semibold">
              Your notes
            </Label>
            <Textarea
              id="notes"
              className="mt-3 min-h-24"
              placeholder="Anything you already know about this business."
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </section>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="surface p-6">
            <h2 className="text-base font-semibold">Ready to analyze</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              One analysis costs 1 credit. Nothing is charged if it fails.
            </p>
            <Button type="submit" className="mt-5 h-11 w-full" disabled={busy || remaining <= 0}>
              <Sparkles className="size-4" />
              {busy ? "Working…" : "Analyze Now"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="mt-2 h-11 w-full"
              disabled={busy}
              onClick={() => void submit(false)}
            >
              Save without analyzing
            </Button>
            {remaining <= 0 && (
              <p className="mt-3 text-xs text-destructive">
                You've used all {limit} analyses this month.
              </p>
            )}
          </div>
        </aside>
      </form>
      <Dialog open={duplicates.length > 0} onOpenChange={(open) => { if (!open) setDuplicates([]); }}>
        <DialogContent><DialogHeader><DialogTitle>Already in this account</DialogTitle><DialogDescription>Open the existing prospect, merge this new information into it, or create a separate record.</DialogDescription></DialogHeader>
          <ul className="space-y-2 text-sm">{duplicates.map((duplicate) => <li key={duplicate.id}><Button variant="link" onClick={() => navigate({ to: "/prospects/$id", params: { id: duplicate.id } })}>Open {duplicate.business_name}</Button></li>)}</ul>
          <DialogFooter><Button variant="outline" onClick={() => { setDuplicates([]); void submit(pendingAnalysis, "merge"); }}>Merge</Button>{(!scope || ["owner", "admin", "manager"].includes(acct.account?.role ?? "")) && <Button onClick={() => { setDuplicates([]); void submit(pendingAnalysis, "create"); }}>Create anyway</Button>}</DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
