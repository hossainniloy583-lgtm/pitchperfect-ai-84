import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAccountScope } from "@/lib/account-scope";
import { copyPersonalToClient } from "@/lib/agency-scope.functions";

type What = "offers" | "proof" | "knowledge";
const LABEL: Record<What, string> = { offers: "offers", proof: "proof", knowledge: "confirmed knowledge" };

/**
 * Agency A1b: inside a client account, copy (never link) the caller's Personal items into that client.
 * The server re-checks the role; knowledge copies need owner/admin, so the button is hidden for other roles.
 */
export function CopyFromPersonal({ what, invalidate }: { what: What; invalidate: string[][] }) {
  const { account, ready } = useAccountScope();
  const qc = useQueryClient();
  const copy = useServerFn(copyPersonalToClient);
  const [busy, setBusy] = useState(false);
  if (!ready || !account) return null;
  if (what === "knowledge" && !["owner", "admin"].includes(account.role)) return null;
  const run = async () => {
    setBusy(true);
    try {
      const r = await copy({ data: { orgId: account.orgId, spaceId: account.spaceId, offers: what === "offers", proof: what === "proof", knowledge: what === "knowledge" } });
      const n = r[what];
      toast.success(n ? `Copied ${n} ${LABEL[what]} item${n === 1 ? "" : "s"} to ${account.name}` : `Nothing new to copy — ${account.name} already has your ${LABEL[what]}.`);
      if (what === "proof" && r.skippedFiles) toast.message(`${r.skippedFiles} private file${r.skippedFiles === 1 ? "" : "s"} stayed in Personal; the text and links were copied.`);
      await Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not copy.");
    } finally { setBusy(false); }
  };
  return (
    <div className="mb-4 flex flex-col gap-2 rounded-xl border border-border bg-card p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground">You're in <span className="font-medium text-foreground">{account.name}</span>. Your Personal {LABEL[what]} isn't shared here until you copy it.</p>
      <Button size="sm" variant="outline" onClick={run} disabled={busy} className="shrink-0"><Copy className="size-4" />{busy ? "Copying…" : `Copy my Personal ${LABEL[what]}`}</Button>
    </div>
  );
}
