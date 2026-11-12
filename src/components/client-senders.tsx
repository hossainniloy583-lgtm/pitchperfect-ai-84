import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import { getSenderIdentities, saveSenderIdentity } from "@/lib/sender-identities.functions";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

export function ClientSendersTab({ orgId, spaceId }: { orgId: string; spaceId: string }) {
  const scope = { orgId, spaceId };
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["sender-identities", `client:${spaceId}`], queryFn: () => getSenderIdentities({ data: { scope } }) });
  const [fromName, setFromName] = useState(""); const [fromEmail, setFromEmail] = useState(""); const [replyTo, setReplyTo] = useState("");
  const [signature, setSignature] = useState(""); const [address, setAddress] = useState(""); const [cap, setCap] = useState("50"); const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveSenderIdentity({ data: { ...scope, fromName, fromEmail, replyTo: replyTo || null, signature, physicalAddress: address || null, dailySendCap: Number(cap) } });
      setFromName(""); setFromEmail(""); setReplyTo(""); setSignature(""); setAddress("");
      await query.refetch(); toast.success("Sender identity created");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save sender"); } finally { setBusy(false); }
  };
  return <div className="space-y-4">
    <div><h3 className="text-sm font-medium">Client sending identities</h3><p className="mt-1 text-xs text-muted-foreground">Only this client’s staff can pick these identities. Unverified domains cannot send.</p><p className="mt-2 text-xs text-muted-foreground">Email sending: not configured</p></div>
    <div className="space-y-2">{query.data?.identities.map(identity => <div key={identity.id} className="rounded-md border border-border p-3 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{identity.from_name} · {identity.from_email}</p><span className={identity.domain_verified ? "text-success" : "text-warning"}>{identity.domain_verified ? "Verified" : "Not verified"}</span></div><p className="mt-1 text-muted-foreground">Reply to {identity.reply_to ?? identity.from_email} · Daily cap {identity.daily_send_cap}</p></div>)}</div>
    <div className="grid gap-3 sm:grid-cols-2"><Field id="sender-name" label="From name"><Input id="sender-name" value={fromName} onChange={e => setFromName(e.target.value)} maxLength={120} /></Field><Field id="sender-email" label="From email"><Input id="sender-email" type="email" value={fromEmail} onChange={e => setFromEmail(e.target.value)} /></Field></div>
    <div className="grid gap-3 sm:grid-cols-2"><Field id="sender-reply" label="Reply-to email (optional)"><Input id="sender-reply" type="email" value={replyTo} onChange={e => setReplyTo(e.target.value)} /></Field><Field id="sender-cap" label="Daily send cap"><Input id="sender-cap" type="number" min={1} max={10000} value={cap} onChange={e => setCap(e.target.value)} /></Field></div>
    <Field id="sender-signature" label="Signature"><Textarea id="sender-signature" value={signature} onChange={e => setSignature(e.target.value)} maxLength={4000} /></Field>
    <Field id="sender-address" label="Physical address (optional compliance footer)"><Textarea id="sender-address" value={address} onChange={e => setAddress(e.target.value)} maxLength={1000} /></Field>
    <Button disabled={busy || !fromName.trim() || !fromEmail.trim()} onClick={save}><Mail className="size-4" />{busy ? "Saving…" : "Create sender identity"}</Button>
  </div>;
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) { return <div><Label htmlFor={id}>{label}</Label><div className="mt-1.5">{children}</div></div>; }
