import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getSenderIdentities, setOutreachSenderIdentity } from "@/lib/sender-identities.functions";
import { useAccountScope } from "@/lib/account-scope";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function SenderIdentitySelect({ draftId, channel, currentIdentityId, onChanged }: { draftId: string; channel: string; currentIdentityId: string | null; onChanged?: () => Promise<void> | void }) {
  const { scope, key } = useAccountScope();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ["sender-identities", key], queryFn: () => getSenderIdentities({ data: { scope } }), enabled: channel === "email" });
  if (channel !== "email") return null;
  const selected = query.data?.identities.find(identity => identity.id === currentIdentityId);
  const choose = async (value: string) => {
    setBusy(true);
    try {
      await setOutreachSenderIdentity({ data: { draftId, identityId: value === "none" ? null : value, scope } });
      await Promise.all([qc.invalidateQueries({ queryKey: ["outreach"] }), qc.invalidateQueries({ queryKey: ["client-approvals"] })]);
      await onChanged?.();
      toast.success("Draft sender updated; any earlier approval was reset");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not change sender"); } finally { setBusy(false); }
  };
  return <div className="mt-3 rounded-md border border-border p-3 text-xs">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Select value={currentIdentityId ?? "none"} onValueChange={choose} disabled={busy}>
        <SelectTrigger aria-label="Sender identity" className="sm:max-w-sm"><SelectValue placeholder="Choose a sender identity" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No sender selected</SelectItem>
          {(query.data?.identities ?? []).map(identity => <SelectItem key={identity.id} value={identity.id}>{identity.from_name} · {identity.from_email}</SelectItem>)}
        </SelectContent>
      </Select>
      <span className={selected?.domain_verified ? "text-success" : "text-warning"}>{selected ? selected.domain_verified ? "Domain verified" : "Not verified" : "Choose this account’s sender"}</span>
    </div>
    <p className="mt-2 text-muted-foreground">Email sending: not configured{selected ? ` · Daily cap ${selected.daily_send_cap}` : ""}</p>
  </div>;
}
