import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { sendClientShare } from "@/lib/portal.functions";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";

export function ClientShareButton({ orgId, spaceId, ids, kind }: { orgId: string; spaceId: string; ids: string[]; kind: "leads" | "drafts" }) {
  const [open, setOpen] = useState(false), [contacts, setContacts] = useState(false), [busy, setBusy] = useState(false);
  const share = useServerFn(sendClientShare);
  return <><Button variant="outline" disabled={!ids.length} onClick={() => setOpen(true)}><Send className="size-4" />Send to client for approval</Button><Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle>Send {ids.length} {kind === "leads" ? "prospects" : "drafts"} for approval</DialogTitle><DialogDescription>A separate snapshot will be shared with this client.</DialogDescription></DialogHeader><label className="flex items-center gap-3 text-sm"><Checkbox checked={contacts} onCheckedChange={v => setContacts(v === true)} />Include contact names/emails</label><Button disabled={busy} onClick={async () => { setBusy(true); try { await share({ data: { orgId, spaceId, kind, ids, includeContacts: contacts } }); toast.success("Sent to client for approval"); setOpen(false); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not share"); } finally { setBusy(false); } }}>Send for approval</Button></DialogContent></Dialog></>;
}