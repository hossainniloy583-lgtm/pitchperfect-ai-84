import { useEffect, useState } from "react";
import { useAccountScope } from "@/lib/account-scope";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deleteContact, getProspectCrm, saveContact, saveDeal, syncLeadContact } from "@/lib/crm.functions";
import { assignProspects } from "@/lib/prospect-assignees.functions";
import { listWorkspacePeople } from "@/lib/profiles.functions";
import { updateProspect } from "@/lib/prospects.functions";
import { meetingIcs } from "@/lib/crm";

type P = { id: string; business_name: string; status: string; assignee_id?: string | null; next_action?: string | null; next_action_due?: string | null; outcome?: string | null };

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

export function CrmPanel({ prospect, onChanged }: { prospect: P; onChanged: () => void }) {
  const qc = useQueryClient();
  const { scope, key: acctKey, ready } = useAccountScope();
  const key = ["crm", prospect.id, acctKey];
  const { data } = useQuery({ queryKey: key, queryFn: () => getProspectCrm({ data: { prospectId: prospect.id, scope } }), enabled: ready });
  const [f, setF] = useState({ next_action: "", next_action_due: "" });
  const { data: people } = useQuery({ queryKey: ["prospect-staff", scope?.orgId], queryFn: () => listWorkspacePeople({ data: { orgId: scope!.orgId } }), enabled: Boolean(scope && ready) });
  const staff = (people ?? []).filter((person) => !person.is_guest && (["owner", "admin"].includes(person.role) || person.spaceIds.includes(scope?.spaceId ?? "")));
  const [deal, setDeal] = useState({ title: "", value: "", currency: "USD", outcome: "open" });
  const [c, setC] = useState({ full_name: "", title: "", email: "", linkedin_url: "" });
  const [meet, setMeet] = useState("");

  useEffect(() => {
    setF({ next_action: prospect.next_action ?? "", next_action_due: prospect.next_action_due?.slice(0, 10) ?? "" });
  }, [prospect.id, prospect.next_action, prospect.next_action_due]);
  useEffect(() => {
    if (data?.deal) setDeal({ title: data.deal.title, value: data.deal.value?.toString() ?? "", currency: data.deal.currency, outcome: data.deal.outcome });
  }, [data?.deal]);
  useEffect(() => {
    if (data && data.contacts.length === 0) syncLeadContact({ data: { prospectId: prospect.id, scope } }).then((r) => { if (r.created) qc.invalidateQueries({ queryKey: key }); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.contacts.length, prospect.id]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    try { await fn(); toast.success(ok); qc.invalidateQueries({ queryKey: key }); onChanged(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Something went wrong"); }
  }

  return (
    <section className="surface mt-5 grid gap-6 p-5 lg:grid-cols-3">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Next step</h3>
        <div><Label htmlFor="assignee">Assignee</Label>{scope ? <Select value={prospect.assignee_id ?? "unassigned"} onValueChange={(value) => run(() => assignProspects({ data: { prospectIds: [prospect.id], staffIds: value === "unassigned" ? [] : [value], scope } }), "Assignee updated")}><SelectTrigger id="assignee"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unassigned">Unassigned</SelectItem>{staff.map((person) => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent></Select> : <p className="text-sm text-muted-foreground">You</p>}</div>
        <div><Label htmlFor="na">Next action</Label><Input id="na" value={f.next_action} maxLength={300} onChange={(e) => setF({ ...f, next_action: e.target.value })} placeholder="e.g. Call to confirm budget" /></div>
        <div><Label htmlFor="due">Due</Label><Input id="due" type="date" value={f.next_action_due} onChange={(e) => setF({ ...f, next_action_due: e.target.value })} /></div>
        <Button size="sm" onClick={() => run(() => updateProspect({ data: { id: prospect.id, scope, patch: { next_action: f.next_action || null, next_action_due: f.next_action_due ? new Date(f.next_action_due).toISOString() : null } } }), "Next step saved")}>Save next step</Button>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Contacts</h3>
        {(data?.contacts ?? []).map((ct) => (
          <div key={ct.id} className="flex items-start justify-between gap-2 rounded-md border border-border p-2 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{ct.full_name}{ct.is_primary && <span className="ml-1 text-xs text-primary">primary</span>}</p>
              <p className="truncate text-xs text-muted-foreground">{[ct.title, ct.email, ct.linkedin_url].filter(Boolean).join(" · ") || "No contact details"}</p>
              <p className="text-xs text-muted-foreground">Source: {ct.source} · {ct.verification.replace(/_/g, " ")}</p>
            </div>
            <Button size="icon" variant="ghost" aria-label="Remove contact" onClick={() => run(() => deleteContact({ data: { id: ct.id, scope } }), "Contact removed")}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <div className="grid gap-2">
          <Input placeholder="Full name" value={c.full_name} onChange={(e) => setC({ ...c, full_name: e.target.value })} />
          <Input placeholder="Job title" value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} />
          <Input placeholder="Email" type="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} />
          <Input placeholder="LinkedIn profile link" value={c.linkedin_url} onChange={(e) => setC({ ...c, linkedin_url: e.target.value })} />
          <Button size="sm" variant="outline" disabled={!c.full_name.trim()} onClick={() => run(async () => { await saveContact({ data: { prospectId: prospect.id, scope, ...c, is_primary: !data?.contacts.length } }); setC({ full_name: "", title: "", email: "", linkedin_url: "" }); }, "Contact added")}><UserPlus className="size-4" /> Add contact</Button>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Deal</h3>
        <Input placeholder="Deal title, e.g. Website redesign" value={deal.title} onChange={(e) => setDeal({ ...deal, title: e.target.value })} />
        <div className="flex gap-2">
          <Input placeholder="Value" inputMode="decimal" value={deal.value} onChange={(e) => setDeal({ ...deal, value: e.target.value })} />
          <Input className="w-20" maxLength={3} value={deal.currency} onChange={(e) => setDeal({ ...deal, currency: e.target.value.toUpperCase() })} aria-label="Currency" />
        </div>
        <Select value={deal.outcome} onValueChange={(v) => setDeal({ ...deal, outcome: v })}>
          <SelectTrigger aria-label="Outcome"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem><SelectItem value="won">Won</SelectItem>
            <SelectItem value="lost">Lost</SelectItem><SelectItem value="no_decision">No decision</SelectItem>
          </SelectContent>
        </Select>
        <Button size="sm" disabled={!deal.title.trim()} onClick={() => run(() => saveDeal({ data: { prospectId: prospect.id, scope, title: deal.title, value: deal.value ? Number(deal.value.replace(/[,\s]/g, "")) : null, currency: deal.currency.length === 3 ? deal.currency : "USD", outcome: deal.outcome as "open" } }), "Deal saved")}>Save deal</Button>
        <p className="text-xs text-muted-foreground">Setting an outcome doesn't move the stage — you stay in control of that.</p>

        {prospect.status === "Meeting Booked" && (
          <div className="space-y-2 border-t border-border pt-3">
            <h4 className="text-xs font-semibold uppercase">Meeting handoff</h4>
            <Input type="datetime-local" value={meet} onChange={(e) => setMeet(e.target.value)} aria-label="Meeting time" />
            <Button size="sm" variant="outline" disabled={!meet} onClick={() => download(`meeting-${prospect.business_name.replace(/\W+/g, "-")}.ics`, meetingIcs({ title: `Meeting · ${prospect.business_name}`, start: new Date(meet), minutes: 30, uid: prospect.id, description: [deal.title && `Deal: ${deal.title}`, f.next_action && `Next: ${f.next_action}`, data?.contacts[0] && `Contact: ${data.contacts[0].full_name}`].filter(Boolean).join("\n") }), "text/calendar")}>
              <CalendarPlus className="size-4" /> Download calendar file
            </Button>
            <p className="text-xs text-muted-foreground">Opens in your own calendar. Rover never sends invites.</p>
          </div>
        )}
      </div>
    </section>
  );
}
