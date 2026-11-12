import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useMyContext } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PLANS, SERVICES } from "@/lib/prospectiq";
import { updateProfile, updateServices, saveAgencyContext } from "@/lib/profile.functions";
import { cn } from "@/lib/utils";
import { OffersPanel } from "@/components/offers-panel";
import { SecurityPanel } from "@/components/security-panel";
import { SuppressionPanel } from "@/components/suppression-panel";
import { getMfaGate } from "@/lib/security.functions";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Rover" },
      { name: "description", content: "Manage your profile, services, AI preferences and plan." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Settings — Rover" },
      { property: "og:description", content: "Manage your profile, services and plan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { tab?: "profile" | "services" | "offers" | "ai" | "context" | "billing" | "security" | "suppression" } =>
    ["profile", "services", "offers", "ai", "context", "billing", "security", "suppression"].includes(String(s["tab"])) ? { tab: s["tab"] as "profile" } : {},
  component: SettingsPage,
});

function SettingsPage() {
  const { tab } = Route.useSearch();
  const { data: me } = useMyContext();
  const queryClient = useQueryClient();
  const { data: mfaGate } = useQuery({ queryKey: ["mfa-gate"], queryFn: () => getMfaGate(), staleTime: 0 });
  const [profile, setProfile] = useState({
    full_name: "",
    agency_name: "",
    website: "",
    outreach_tone: "Professional",
    outreach_length: "Medium",
    target_markets: "",
    agency_description: "",
  });
  const [services, setServices] = useState<string[]>([]);
  const [context, setContext] = useState<Record<string, string>>({});
  const [serviceCards, setServiceCards] = useState<{ service_name: string; description: string; ideal_customer: string; problems_solved: string; typical_pricing: string; proof: string }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!me) return;
    setProfile({
      full_name: me.profile?.full_name ?? "",
      agency_name: me.profile?.agency_name ?? "",
      website: me.profile?.website ?? "",
      outreach_tone: me.profile?.outreach_tone ?? "Professional",
      outreach_length: me.profile?.outreach_length ?? "Medium",
      target_markets: me.profile?.target_markets ?? "",
      agency_description: me.profile?.agency_description ?? "",
    });
    setServices(me.services ?? []);
    setContext((me.profile?.ai_context as Record<string, string> | null) ?? {});
    setServiceCards((me.serviceCards ?? []).map((s) => ({ service_name: s.service_name, description: s.description ?? "", ideal_customer: s.ideal_customer ?? "", problems_solved: s.problems_solved ?? "", typical_pricing: s.typical_pricing ?? "", proof: s.proof ?? "" })));
  }, [me]);

  async function saveProfile() {
    setSaving(true);
    try {
      await updateProfile({ data: profile });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      toast.success("Settings saved");
    } catch {
      toast.error("We couldn't save your settings", { description: "Please try again." });
    } finally {
      setSaving(false);
    }
  }

  async function saveServices() {
    setSaving(true);
    try {
      await updateServices({ data: { services } });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      toast.success("Services updated");
    } catch {
      toast.error("We couldn't save your services", { description: "Please try again." });
    } finally {
      setSaving(false);
    }
  }

  const used = me?.usage?.analyses_used ?? 0;
  const limit = me?.usage?.analysis_limit ?? 3;
  const plan = me?.subscription?.plan ?? "Free";
  const fields: { heading: string; items: [string, string][] }[] = [
    { heading: "Ideal customer profile", items: [["industries", "Industries"], ["company_sizes", "Company sizes"], ["locations", "Locations"], ["business_types", "Business types"], ["target_roles", "Roles to target"], ["revenue_range", "Revenue range"], ["technology_signals", "Technology signals"], ["excluded_industries", "Excluded industries"]] },
    { heading: "Positioning & proof", items: [["differentiators", "Differentiators"], ["value_proposition", "Value proposition"], ["offers", "Offers"], ["guarantees", "Guarantees"], ["case_studies", "Case studies"], ["proof_points", "Proof points"], ["client_results", "Client results"]] },
    { heading: "Outreach preferences", items: [["preferred_cta", "Preferred call to action"], ["formality", "Formality"], ["aggressiveness", "Directness"], ["personalization", "Personalization level"], ["words_to_avoid", "Words to avoid"], ["phrases_to_avoid", "Phrases to avoid"], ["example_messages", "Example messages you like"]] },
  ];
  async function saveContext() {
    setSaving(true);
    try { await saveAgencyContext({ data: { context, services: serviceCards } }); await queryClient.invalidateQueries({ queryKey: ["me"] }); toast.success("Agency context saved"); }
    catch { toast.error("Could not save agency context"); }
    finally { setSaving(false); }
  }

  if (mfaGate?.required && !mfaGate.aal2) return <AppShell title="Security" subtitle="Two-factor verification required"><SecurityPanel enforced /></AppShell>;

  return (
    <AppShell title="Settings" subtitle="Your account, services and billing">
      <Tabs defaultValue={tab ?? "profile"}>
        <TabsList className="mb-5">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="services">My Services</TabsTrigger>
          <TabsTrigger value="offers">Offers</TabsTrigger>
          <TabsTrigger value="ai">AI Preferences</TabsTrigger>
          <TabsTrigger value="context">Agency AI context</TabsTrigger>
          <TabsTrigger value="billing">Billing</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="suppression">Suppression</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <div className="surface max-w-2xl space-y-4 p-6">
            <div className="space-y-2">
              <Label htmlFor="full_name">Full name</Label>
              <Input
                id="full_name"
                className="h-11"
                value={profile.full_name}
                onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" className="h-11" value={me?.profile?.email ?? ""} disabled />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agency_name">Agency / business name</Label>
              <Input
                id="agency_name"
                className="h-11"
                value={profile.agency_name}
                onChange={(e) => setProfile({ ...profile, agency_name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="website">Your website</Label>
              <Input
                id="website"
                className="h-11"
                value={profile.website}
                onChange={(e) => setProfile({ ...profile, website: e.target.value })}
              />
            </div>
            <Button onClick={saveProfile} disabled={saving} className="h-11">
              Save changes
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="context" className="max-w-3xl space-y-7">
          <p className="text-sm text-muted-foreground">Rover uses this information to tailor fit, recommendations and messages. Add only claims you can substantiate.</p>
          <section className="border-b border-border pb-6"><h2 className="font-semibold">Your services</h2><div className="mt-4 space-y-4">{serviceCards.map((card, i) => <div key={`${card.service_name}-${i}`} className="border border-border p-4"><div className="flex items-center justify-between gap-2"><Input aria-label="Service name" value={card.service_name} onChange={(e) => setServiceCards((old) => old.map((x, n) => n === i ? { ...x, service_name: e.target.value } : x))} /><Button variant="ghost" size="sm" onClick={() => setServiceCards((old) => old.filter((_, n) => n !== i))}>Remove</Button></div><div className="mt-3 grid gap-3 sm:grid-cols-2">{([ ["description", "Description"], ["ideal_customer", "Ideal customer"], ["problems_solved", "Problems solved"], ["typical_pricing", "Typical pricing"], ["proof", "Proof / case studies"] ] as const).map(([key, label]) => <div key={key}><Label htmlFor={`${key}-${i}`}>{label}</Label><Textarea id={`${key}-${i}`} className="mt-1 min-h-16" value={card[key]} onChange={(e) => setServiceCards((old) => old.map((x, n) => n === i ? { ...x, [key]: e.target.value } : x))} /></div>)}</div></div>)}</div><Button variant="outline" size="sm" className="mt-3" onClick={() => setServiceCards((old) => [...old, { service_name: "", description: "", ideal_customer: "", problems_solved: "", typical_pricing: "", proof: "" }])}>Add service</Button></section>
          {fields.map((group) => <section key={group.heading} className="border-b border-border pb-6"><h2 className="font-semibold">{group.heading}</h2><div className="mt-4 grid gap-4 sm:grid-cols-2">{group.items.map(([key, label]) => <div key={key}><Label htmlFor={`context-${key}`}>{label}</Label><Textarea id={`context-${key}`} className="mt-1 min-h-16" value={context[key] ?? ""} onChange={(e) => setContext((old) => ({ ...old, [key]: e.target.value }))} /></div>)}</div></section>)}
          <Button disabled={saving} onClick={saveContext}>Save agency context</Button>
        </TabsContent>

        <TabsContent value="offers">
          <OffersPanel />
        </TabsContent>

        <TabsContent value="services">
          <div className="surface max-w-2xl p-6">
            <h2 className="text-base font-semibold">Services you offer</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Quick list of service names. Once you have offer cards, Rover recommends only confirmed offers from the Offers tab.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {SERVICES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={services.includes(s)}
                  onClick={() =>
                    setServices((prev) =>
                      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
                    )
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors",
                    services.includes(s)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:bg-secondary",
                  )}
                >
                  {services.includes(s) && <Check className="size-3.5" aria-hidden />}
                  {s}
                </button>
              ))}
            </div>
            <Button onClick={saveServices} disabled={saving} className="mt-6 h-11">
              Save services
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="ai">
          <div className="surface max-w-2xl space-y-4 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="tone">Default outreach tone</Label>
                <Select
                  value={profile.outreach_tone}
                  onValueChange={(v) => setProfile({ ...profile, outreach_tone: v })}
                >
                  <SelectTrigger id="tone" className="h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["Professional", "Friendly", "Direct", "Consultative"].map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="length">Default message length</Label>
                <Select
                  value={profile.outreach_length}
                  onValueChange={(v) => setProfile({ ...profile, outreach_length: v })}
                >
                  <SelectTrigger id="length" className="h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["Short", "Medium", "Detailed"].map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="markets">Target markets</Label>
              <Input
                id="markets"
                className="h-11"
                value={profile.target_markets}
                onChange={(e) => setProfile({ ...profile, target_markets: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="desc">About your agency</Label>
              <Textarea
                id="desc"
                className="min-h-28"
                placeholder="What you do, who you help and what makes you different."
                value={profile.agency_description}
                onChange={(e) => setProfile({ ...profile, agency_description: e.target.value })}
              />
            </div>
            <Button onClick={saveProfile} disabled={saving} className="h-11">
              Save preferences
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="security"><SecurityPanel /></TabsContent>
        <TabsContent value="suppression"><div className="surface max-w-3xl p-5 sm:p-6"><SuppressionPanel /></div></TabsContent>

        <TabsContent value="billing">
          <div className="surface max-w-2xl p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-semibold">{plan} plan</h2>
              <span className="text-sm text-muted-foreground tabular-nums">
                {used} / {limit} analyses used
              </span>
            </div>
            <Progress value={limit ? (used / limit) * 100 : 0} className="mt-4 h-2" />
            <p className="mt-3 text-sm text-muted-foreground">
              Usage resets at the start of each month.
            </p>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((p) => (
              <div key={p.id} className={cn("surface p-5", p.name === plan && "ring-2 ring-primary")}>
                <h3 className="font-semibold">{p.name}</h3>
                <p className="mt-1 text-2xl font-bold tracking-tight">
                  {p.price}
                  <span className="text-sm font-normal text-muted-foreground">{p.period}</span>
                </p>
                <ul className="mt-4 space-y-1.5 text-sm text-muted-foreground">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                      {f}
                    </li>
                  ))}
                </ul>
                {p.name === plan ? (
                  <p className="mt-5 text-sm font-medium text-primary">Current plan</p>
                ) : (
                  <Button
                    variant="outline"
                    className="mt-5 w-full"
                    onClick={() =>
                      toast("Billing is coming soon", {
                        description: "Card payments will be enabled shortly.",
                      })
                    }
                  >
                    Upgrade
                  </Button>
                )}
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
