import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Compass, MessageSquareText, RotateCcw, ScanSearch, Send, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";

type Message = { role: "user" | "assistant"; content: string };
type Mode = "Discover" | "Analyze" | "Outreach";
const prompts: Record<Mode, string[]> = {
  Discover: ["Help me target dental clinic owners in Manchester", "Find the right audience for my web design agency", "Refine a search for B2B SaaS founders in Berlin"],
  Analyze: ["A clinic asks visitors to call to book. What opportunity might that create?", "What evidence should I check before pitching SEO?", "How would you assess a prospect's website?"],
  Outreach: ["Write a short email offering online booking to a dental clinic", "Help me write a natural LinkedIn opening", "Write a polite follow-up to an unanswered proposal"],
};
const modes = [{ name: "Discover", icon: Compass }, { name: "Analyze", icon: ScanSearch }, { name: "Outreach", icon: Send }] as const;

export function LandingDemo() {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("Discover");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const active = useRef(false);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const el = transcript.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  async function ask(text: string) {
    const content = text.trim();
    if (!content || active.current) return;
    active.current = true;
    const userMessage: Message = { role: "user", content };
    const history = [...messages.filter((m) => m.content), userMessage].slice(-9);
    setInput(""); setError(""); setBusy(true); follow.current = true;
    setMessages([...history, { role: "assistant", content: "" }]);
    const abort = new AbortController();
    controller.current = abort;
    let output = "";
    let paint = 0;
    const render = () => setMessages([...history, { role: "assistant", content: output }]);
    try {
      const response = await fetch("/api/public/demo", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }), signal: abort.signal,
      });
      if (!response.ok) throw new Error(await response.text());
      if (!response.body) throw new Error("The connection was interrupted. Please try again.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      while (!done) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") { done = true; break; }
          try {
            const parsed = JSON.parse(data) as { type?: string; delta?: string };
            if (parsed.type === "response.output_text.delta") output += parsed.delta ?? "";
            if (parsed.type === "response.failed" || parsed.type === "error") throw new Error("Rover couldn't finish that reply. Please try again.");
            if (parsed.type === "response.completed") done = true;
          } catch (err) { if (err instanceof Error && !(err instanceof SyntaxError)) throw err; }
        }
        // Paint batches, not every token, so the rest of the page stays smooth.
        if (!paint) paint = window.setTimeout(() => { paint = 0; render(); }, 80);
      }
      if (!output.trim()) throw new Error("Rover couldn't finish that reply. Please try again.");
    } catch (err) {
      if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Please try again shortly.");
      if (!output) setInput(content);
    } finally {
      window.clearTimeout(paint);
      if (output) render(); else setMessages(history);
      setBusy(false); active.current = false;
      if (controller.current === abort) controller.current = null;
    }
  }

  return (
    <div className="mx-auto max-w-5xl text-left" aria-label="Interactive Rover AI conversation">
      <div className="overflow-hidden border border-border bg-card shadow-[var(--shadow-elevated)]">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2"><Compass className="size-5 text-primary" /><span className="text-sm font-semibold">Rover workspace</span></div>
          <span className="flex items-center gap-2 text-[11px] text-muted-foreground"><span className="size-1.5 rounded-full bg-success" /> Live AI demo</span>
        </div>
        <div className="grid min-w-0 lg:grid-cols-[170px_minmax(0,1fr)_200px]">
          <aside className="border-b border-border bg-secondary/50 p-3 lg:border-r lg:border-b-0">
            <p className="hidden px-3 py-3 text-[10px] font-bold uppercase text-muted-foreground lg:block">Conversations</p>
            <div className="flex gap-1 lg:flex-col" role="tablist" aria-label="Demo focus">
              {modes.map(({ name, icon: Icon }) => <Button key={name} type="button" role="tab" aria-selected={mode === name} variant={mode === name ? "secondary" : "ghost"} onClick={() => setMode(name)} className={`flex-1 justify-start px-2 text-xs lg:flex-none lg:px-3 ${mode === name ? "text-primary" : "text-muted-foreground"}`}><Icon className="size-4" />{name}</Button>)}
            </div>
            <Button type="button" variant="ghost" size="sm" disabled={busy || !messages.length} onClick={() => { setMessages([]); setError(""); setInput(""); }} className="mt-3 hidden w-full justify-start text-xs text-muted-foreground lg:flex"><RotateCcw className="size-3.5" /> New conversation</Button>
          </aside>
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
              <div className="flex items-center gap-2.5"><span className="flex size-8 items-center justify-center bg-accent text-primary"><Sparkles className="size-4" /></span><div><p className="text-sm font-semibold">Rover AI</p><p className="text-[11px] text-muted-foreground">Your prospecting assistant</p></div></div>
              <Button type="button" size="icon" variant="ghost" aria-label="New conversation" title="New conversation" disabled={busy || !messages.length} onClick={() => { setMessages([]); setError(""); setInput(""); }} className="size-8 lg:hidden"><RotateCcw className="size-3.5" /></Button>
            </div>
            <div ref={transcript} data-lenis-prevent onScroll={() => { const el = transcript.current; if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} className="demo-transcript h-[330px] overflow-y-auto overscroll-contain px-4 py-5 sm:h-[360px] sm:px-5" role="log" aria-label="Conversation with Rover" aria-live="off">
              {!messages.length && <div className="animate-demo-enter"><div className="max-w-[95%] border border-border bg-secondary p-4 text-sm leading-6"><p className="font-semibold">Hi, I'm Rover.</p><p className="mt-2">Who would you like to reach? Tell me about your services and ideal client, or ask me to help with an outreach message.</p></div><div className="mt-5 space-y-2">{prompts[mode].map((prompt) => <Button key={prompt} type="button" variant="outline" onClick={() => void ask(prompt)} className="h-auto w-full justify-between gap-3 whitespace-normal px-3 py-2.5 text-left text-xs font-medium"><span>{prompt}</span><ArrowUpRight className="size-3.5 shrink-0" /></Button>)}</div></div>}
              <div className="space-y-4">{messages.map((message, i) => <div key={i} className={message.role === "user" ? "ml-auto max-w-[90%]" : "max-w-[95%]"}><p className={`mb-1.5 text-[10px] font-semibold text-muted-foreground ${message.role === "user" ? "text-right" : ""}`}>{message.role === "user" ? "You" : "Rover"}</p><div className={`whitespace-pre-wrap break-words px-4 py-3 text-sm leading-6 ${message.role === "user" ? "bg-primary text-primary-foreground" : "border border-border bg-secondary"}`}>{message.content || (busy ? <span className="flex items-center gap-2 text-muted-foreground"><MessageSquareText className="size-4 motion-safe:animate-pulse" /> Thinking…</span> : "Reply stopped.")}</div></div>)}</div>
            </div>
            <div className="border-t border-border p-3 sm:p-4">
              {error && <p role="alert" className="mb-3 text-xs leading-5 text-destructive">{error}</p>}
              <form onSubmit={(e) => { e.preventDefault(); void ask(input); }} className="demo-input flex items-center gap-3 border border-border bg-secondary px-3 py-2">
                <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Message Rover…" aria-label="Message Rover" className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground" maxLength={1000} disabled={busy} />
                {busy ? <Button type="button" size="icon" aria-label="Stop reply" title="Stop reply" onClick={() => controller.current?.abort()} className="size-9 shrink-0"><Square className="size-3.5" /></Button> : <Button type="submit" size="icon" aria-label="Send message" title="Send message" disabled={!input.trim()} className="size-9 shrink-0"><ArrowUpRight className="size-4" /></Button>}
              </form>
              <p className="mt-2 text-[10px] leading-4 text-muted-foreground">Live AI conversation · No live lead search or verified contact data in this demo.</p>
              <span role="status" className="sr-only">{busy ? "Rover is responding" : messages.length ? "Reply complete" : "Ready"}</span>
            </div>
          </div>
          <aside className="hidden border-l border-border bg-secondary/50 p-5 lg:block">
            <div className="flex size-10 items-center justify-center bg-accent text-primary"><Compass className="size-5" /></div>
            <h3 className="mt-4 text-sm font-semibold">{mode === "Discover" ? "Your next prospect" : mode === "Analyze" ? "Evidence first" : "A better first message"}</h3>
            <p className="mt-3 text-xs leading-6 text-muted-foreground">{mode === "Discover" ? "Define your audience and refine a search brief with Rover." : mode === "Analyze" ? "Explore opportunities from details you share. Unchecked facts stay unknown." : "Draft a message, then ask Rover to adjust the tone or make it shorter."}</p>
            <div className="mt-6 border-t border-border pt-4"><p className="text-[10px] font-semibold uppercase text-muted-foreground">Conversation</p><p className="mt-2 text-xs">{busy ? "Rover is responding" : messages.length ? "Ready for your next message" : "Ready to begin"}</p></div>
            <Button asChild variant="link" className="mt-6 h-auto whitespace-normal p-0 text-xs"><Link to="/signup">Open your workspace <ArrowRight className="size-3.5" /></Link></Button>
          </aside>
        </div>
      </div>
    </div>
  );
}
