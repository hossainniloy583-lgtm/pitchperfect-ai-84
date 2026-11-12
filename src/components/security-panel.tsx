import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getMfaGate, getOrgSecurity, getOrgSso, saveOrgMfaRequirement, saveOrgSso } from "@/lib/security.functions";
import { listWorkspaceOrgs } from "@/lib/workspaces.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSecurityReview, auditSecurityReviewExport } from "@/lib/security-review.functions";
import { SECURITY_SUBPROCESSORS, securityControls } from "@/lib/security-review";
import { downloadSecurityReview } from "@/lib/security-review-pdf";
import { OrgTelegramPanel } from "@/components/org-telegram-panel";

export function SecurityPanel({ enforced = false }: { enforced?: boolean }) {
  const queryClient = useQueryClient();
  const { data: gate } = useQuery({ queryKey: ["mfa-gate"], queryFn: () => getMfaGate() });
  const { data: orgs } = useQuery({ queryKey: ["workspace-orgs"], queryFn: () => listWorkspaceOrgs() });
  const [orgId, setOrgId] = useState<string>("");
  useEffect(() => { if (!orgId) setOrgId(gate?.orgId ?? orgs?.[0]?.id ?? ""); }, [gate, orgs, orgId]);
  const { data: security, refetch: refetchSecurity } = useQuery({ queryKey: ["org-security", orgId], queryFn: () => getOrgSecurity({ data: { orgId } }), enabled: Boolean(orgId) });
  const { data: sso, refetch: refetchSso } = useQuery({ queryKey: ["org-sso", orgId], queryFn: () => getOrgSso({ data: { orgId } }), enabled: Boolean(orgId) });
  const canAdminister = Boolean(security && ["owner", "admin"].includes(security.role));
  const { data: review } = useQuery({ queryKey: ["security-review", orgId], queryFn: () => getSecurityReview({ data: { orgId } }), enabled: Boolean(orgId) && canAdminister });
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enrollment, setEnrollment] = useState<{ id: string; secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [staff, setStaff] = useState(false);
  const [guests, setGuests] = useState(false);
  const [domains, setDomains] = useState("");
  const [autoJoin, setAutoJoin] = useState(false);
  const [ssoOnly, setSsoOnly] = useState(false);
  useEffect(() => { setStaff(security?.requireStaff2fa ?? false); setGuests(security?.requireGuest2fa ?? false); }, [security]);
  useEffect(() => { setDomains(sso?.allowedDomains.join(", ") ?? ""); setAutoJoin(sso?.autoJoin ?? false); setSsoOnly(sso?.ssoOnlyStaff ?? false); }, [sso]);

  const refreshFactors = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) { toast.error(error.message); return; }
    setFactorId(data.totp.find(factor => factor.status === "verified")?.id ?? null);
  }, []);
  useEffect(() => { void refreshFactors(); }, [refreshFactors]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (error) { toast.error(error instanceof Error ? error.message : "Security action failed"); }
    finally { setBusy(false); }
  };
  const enroll = () => run(async () => {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Rover authenticator" });
    if (error) throw error;
    setEnrollment({ id: data.id, secret: data.totp.secret, qr: data.totp.qr_code });
    setCode("");
  });
  const verifyAnd = async (after: () => Promise<void>) => {
    const id = enrollment?.id ?? factorId;
    if (!id) throw new Error("Enroll an authenticator first.");
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: id });
    if (challengeError) throw challengeError;
    const { error } = await supabase.auth.mfa.verify({ factorId: id, challengeId: challenge.id, code });
    if (error) throw error;
    await after();
    setCode("");
    await refreshFactors();
    await queryClient.invalidateQueries({ queryKey: ["mfa-gate"] });
    await refetchSecurity();
  };
  const disable = () => run(async () => {
    if (!factorId) return;
    await verifyAnd(async () => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      setEnrollment(null);
      toast.success("Two-factor authentication disabled");
    });
  });
  const saveRequirement = () => run(async () => {
    if (!orgId) return;
    await saveOrgMfaRequirement({ data: { orgId, requireStaff2fa: staff, requireGuest2fa: guests } });
    toast.success("Organization 2FA requirement saved");
    await queryClient.invalidateQueries({ queryKey: ["mfa-gate"] });
    await refetchSecurity();
  });
  const saveSso = () => run(async () => {
    if (!orgId) return;
    await saveOrgSso({ data: { orgId, allowedDomains: domains.split(/[\s,]+/).filter(Boolean), autoJoin, ssoOnlyStaff: ssoOnly } });
    toast.success("Organization SSO policy saved");
    await refetchSso();
  });

  return <div className="max-w-3xl space-y-6">
    {enforced && <div role="alert" className="border border-warning bg-warning/10 p-4 text-sm"><strong>Two-factor verification required.</strong><p className="mt-1 text-muted-foreground">Enroll and verify an authenticator to continue to this organization. Personal-only use is not restricted.</p></div>}
    <section className="surface space-y-4 p-5 sm:p-6">
      <div className="flex items-center gap-3"><ShieldCheck className="size-5 text-primary" /><div><h2 className="font-semibold">Two-factor authentication</h2><p className="text-sm text-muted-foreground">Use a TOTP authenticator such as 1Password, Authy or Google Authenticator.</p></div></div>
      {factorId ? <p className="text-sm text-success">An authenticator is enabled. A fresh code is required to disable it.</p> : <Button onClick={enroll} disabled={busy}>Enable two-factor authentication</Button>}
      {enrollment && !factorId && <div className="space-y-4 border border-border p-4">
        <img className="size-48 max-w-full bg-background p-2" alt="TOTP authenticator QR code" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(enrollment.qr)}`} />
        <div><Label>Backup setup key</Label><code className="mt-1 block break-all rounded bg-secondary p-3 text-sm">{enrollment.secret}</code><p className="mt-2 text-xs text-muted-foreground">Save this setup key in a password manager before scanning. It is shown only during setup; an org owner/admin can help revoke a lost factor.</p></div>
      </div>}
      {(enrollment || factorId) && <div className="max-w-sm space-y-2"><Label htmlFor="totp-code">Fresh 6-digit code</Label><Input id="totp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} placeholder="123456" /></div>}
      {enrollment && !factorId && <Button disabled={busy || code.length !== 6} onClick={() => run(() => verifyAnd(async () => { setEnrollment(null); toast.success("Two-factor authentication enabled"); }))}>Verify code</Button>}
      {factorId && <Button variant="outline" disabled={busy || code.length !== 6} onClick={disable}>Disable two-factor authentication</Button>}
    </section>
    {orgs && orgs.length > 0 && <section className="surface space-y-4 p-5 sm:p-6">
      <h2 className="font-semibold">Organization requirement</h2>
      <div><Label htmlFor="security-org">Organization</Label><select id="security-org" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={orgId} onChange={event => setOrgId(event.target.value)}>{orgs.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></div>
      <p className="text-sm text-warning">Warning: staff or guests without AAL2 will be restricted to this enroll/verify screen. Verify your own authenticator before enabling a requirement.</p>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={staff} onChange={event => setStaff(event.target.checked)} disabled={!security || !["owner", "admin"].includes(security.role)} />Require 2FA for all staff</label>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={guests} onChange={event => setGuests(event.target.checked)} disabled={!security || !["owner", "admin"].includes(security.role)} />Also require 2FA for client guests</label>
      {security && ["owner", "admin"].includes(security.role) && <Button onClick={saveRequirement} disabled={busy}>Save 2FA requirement</Button>}
    </section>}
    {orgs && orgs.length > 0 && <section className="surface space-y-4 p-5 sm:p-6">
      <div><h2 className="font-semibold">Single sign-on</h2><p className="mt-1 text-sm text-muted-foreground">Google and Microsoft sign-in are available. <strong>SAML SSO: available on request.</strong></p></div>
      <div><Label htmlFor="sso-domains">Allowed email domains</Label><Input id="sso-domains" value={domains} onChange={event => setDomains(event.target.value)} placeholder="agency.com, client.com" disabled={!sso || !["owner", "admin"].includes(sso.role)} /><p className="mt-1 text-xs text-muted-foreground">Comma-separated, up to 20 domains. Auto-join creates a member with no client access until assigned.</p></div>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={autoJoin} onChange={event => setAutoJoin(event.target.checked)} disabled={!sso || !["owner", "admin"].includes(sso.role)} />Auto-join matching Google/Microsoft users as members</label>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={ssoOnly} onChange={event => setSsoOnly(event.target.checked)} disabled={!sso || !["owner", "admin"].includes(sso.role)} />Only allow SSO sign-in for staff</label>
      {sso?.required && !sso.satisfied && <p role="alert" className="text-sm text-warning">This session used a password. Organization data is blocked until you sign in with Google, Microsoft or SAML.</p>}
      {sso && ["owner", "admin"].includes(sso.role) && <Button onClick={saveSso} disabled={busy}>Save SSO policy</Button>}
    </section>}
    {canAdminister && orgId && <OrgTelegramPanel orgId={orgId} />}
    {canAdminister && <section className="surface space-y-5 p-5 sm:p-6" aria-label="Security review pack">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold">Security review pack</h2><p className="mt-1 max-w-xl text-sm text-muted-foreground">A procurement-ready summary generated from this organization’s actual settings. It is not an independent certification.</p></div>
        <Button variant="outline" disabled={!review || busy} onClick={() => run(async () => { if (!review) return; await auditSecurityReviewExport({ data: { orgId: review.orgId } }); await downloadSecurityReview(review); })}><Download className="size-4" />Download Security overview</Button>
      </div>
      {review ? <>
        <div className="grid gap-3 sm:grid-cols-2">{securityControls(review).map(control => <article key={control.name} className="border border-border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{control.name}</h3><span className="text-xs font-medium text-primary">{control.status}</span></div><p className="mt-2 text-xs leading-5 text-muted-foreground">{control.detail}</p></article>)}</div>
        <div><h3 className="text-sm font-semibold">Sub-processors and optional integrations</h3><ul className="mt-3 space-y-2 text-xs text-muted-foreground">{SECURITY_SUBPROCESSORS.map(item => <li key={item.name}><strong className="text-foreground">{item.name}:</strong> {item.purpose}.</li>)}</ul></div>
      </> : <p className="text-sm text-muted-foreground">Loading current controls…</p>}
    </section>}
  </div>;
}
