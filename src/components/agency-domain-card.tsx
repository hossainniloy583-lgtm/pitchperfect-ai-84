import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Globe2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { checkAgencyPortalDomain, getAgencyPortalDomain, removeAgencyPortalDomain, saveAgencyPortalDomain } from "@/lib/agency-domains.functions";
import { portalTxtName, portalTxtValue } from "@/lib/agency-domains";

export function AgencyDomainCard({ orgId }: { orgId: string }) {
  const qc = useQueryClient(), key = ["agency-portal-domain", orgId];
  const { data } = useQuery({ queryKey: key, queryFn: () => getAgencyPortalDomain({ data: { orgId } }) });
  const [domain, setDomain] = useState<string>();
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const save = useMutation({ mutationFn: () => saveAgencyPortalDomain({ data: { orgId, domain: domain ?? data?.domain ?? "" } }), onSuccess: result => { setDomain(result.domain); refresh(); toast.success("Domain saved; add the TXT record next"); }, onError: e => toast.error(e.message) });
  const check = useMutation({ mutationFn: () => checkAgencyPortalDomain({ data: { orgId } }), onSuccess: result => { refresh(); toast[result.status === "verified" ? "success" : "info"](result.status === "verified" ? "Domain verified" : "Still pending; DNS can take time to update"); }, onError: e => toast.error(e.message) });
  const remove = useMutation({ mutationFn: () => removeAgencyPortalDomain({ data: { orgId } }), onSuccess: () => { setDomain(""); refresh(); toast.success("Portal domain removed"); }, onError: e => toast.error(e.message) });
  const currentDomain = data?.domain;
  return <section className="rounded-lg border border-border bg-card p-4 sm:p-5" aria-labelledby="portal-domain-title">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="portal-domain-title" className="flex items-center gap-2 text-sm font-semibold"><Globe2 className="size-4" />Agency portal domain</h2><p className="mt-1 text-sm text-muted-foreground">Use one verified domain for your agency’s client portal and sign-in branding.</p></div>{data && <Badge variant={data.status === "verified" ? "default" : "secondary"}>{data.status === "verified" ? "Verified" : "Pending"}</Badge>}</div>
    <div className="mt-4 flex flex-col gap-2 sm:flex-row"><div className="flex-1"><Label htmlFor="agency-portal-domain" className="sr-only">Portal domain</Label><Input id="agency-portal-domain" placeholder="portal.agency.com" value={domain ?? currentDomain ?? ""} onChange={e => setDomain(e.target.value)} /></div><Button disabled={save.isPending || !(domain ?? currentDomain)?.trim()} onClick={() => save.mutate()}>{data ? "Save domain" : "Add domain"}</Button></div>
    {data && <div className="mt-4 space-y-3 rounded-md bg-secondary/60 p-3 text-sm">
      <div><p className="font-medium">1. Add a TXT record at your domain provider</p><p className="mt-1 break-all text-muted-foreground">Name: <code>{portalTxtName(data.domain)}</code></p><div className="mt-1 flex flex-wrap items-center gap-2"><code className="break-all">Value: {portalTxtValue(data.verification_token)}</code><Button size="icon" variant="ghost" aria-label="Copy TXT value" onClick={() => { void navigator.clipboard.writeText(portalTxtValue(data.verification_token)); toast.success("TXT value copied"); }}><Copy className="size-4" /></Button></div></div>
      <p className="text-muted-foreground">2. Check verification here, then connect the domain in your hosting settings. You handle DNS and SSL in Lovable’s domain settings.</p>
      {data.failure_reason && <p className="text-warning">{data.failure_reason}</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate()}><Check className="size-4" />{check.isPending ? "Checking…" : "Check verification"}</Button><Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove domain</Button></div>
    </div>}
  </section>;
}
