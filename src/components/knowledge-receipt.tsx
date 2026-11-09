import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { getKnowledgeReceipt, proposeKnowledgeFact } from "@/lib/knowledge.functions";
import { receiptCounts, receiptLabel, usedKnowledgeIds } from "@/lib/knowledge-context";

const KIND_LABEL = { fact: "Fact", offer: "Offer", chunk: "From a document, not confirmed", proof: "Proof" } as const;

/** "Used knowledge · 3 facts, 1 offer, 2 sources" — opens a list read with the viewer's own access. */
export function KnowledgeReceipt({ ids, className }: { ids: string[] | null | undefined; className?: string }) {
  const clean = usedKnowledgeIds(ids ?? []);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["knowledge-receipt", clean.join(",")], queryFn: () => getKnowledgeReceipt({ data: { ids: clean } }), enabled: open && clean.length > 0, staleTime: 60_000 });
  if (!clean.length) return null;
  const label = receiptLabel(receiptCounts(clean));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" data-testid="knowledge-receipt" className={`inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground hover:border-primary/40 hover:text-foreground ${className ?? ""}`}>
          <BookOpen className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">Used knowledge · {label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-3" align="start">
        <p className="text-xs font-medium">Knowledge used for this output</p>
        {q.isLoading && <p className="mt-2 text-xs text-muted-foreground">Loading…</p>}
        {q.error && <p className="mt-2 text-xs text-destructive">Couldn't load these items.</p>}
        {q.data && (
          <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto" data-testid="receipt-items">
            {q.data.items.map((i) => (
              <li key={i.cid} className="rounded-md border border-border p-2">
                <a href={i.href} className="block text-xs font-medium text-primary hover:underline">{i.title}</a>
                <p className="text-[11px] text-muted-foreground">{i.team ? "Team · " : ""}{KIND_LABEL[i.kind]}</p>
                {i.snippet && <p className="mt-1 line-clamp-2 text-xs">{i.snippet}</p>}
              </li>
            ))}
            {q.data.privateCount > 0 && <li className="text-xs text-muted-foreground" data-testid="receipt-private">{q.data.privateCount} private item{q.data.privateCount === 1 ? "" : "s"}</li>}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** For an @Rover "not in your knowledge" reply: the summoner suggests a team fact (owners/admins review it). */
export function AddToKnowledgeButton({ replyId, question }: { replyId: string; question: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return <p className="mt-1 text-xs text-muted-foreground">Suggested for team knowledge. An owner or admin will review it.</p>;
  return (
    <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" disabled={busy} onClick={async () => {
      const answer = window.prompt(`Suggest for team knowledge:\n${question.slice(0, 200)}\n\nWhat's the answer?`);
      if (!answer?.trim()) return;
      setBusy(true);
      try { await proposeKnowledgeFact({ data: { origin: "chat", ref: replyId, section: "faq", label: question.slice(0, 120) || "Question", value: answer.trim().slice(0, 2000) } }); setDone(true); toast.success("Suggested for team knowledge"); }
      catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't add it."); }
      finally { setBusy(false); }
    }}>Suggest for team knowledge</Button>
  );
}
