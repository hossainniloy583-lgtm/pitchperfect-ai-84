import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, ImageIcon, Paperclip, Send, X, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { attachFile, getFileUrl, sendMessage, uploadFile } from "@/lib/chat.functions";
import { fileRejection, mentionedIds, type ChatMessage, type ChatPerson } from "@/lib/chat-ui";

export function ChatFile({ file }: { file: NonNullable<ChatMessage["message_files"]>[number] }) {
  const [visible, setVisible] = useState(false); const [lightbox, setLightbox] = useState(false);
  const target = useRef<HTMLDivElement>(null); const image = file.mime.startsWith("image/");
  const url = useQuery({ queryKey: ["chat-file-url", file.id], queryFn: () => getFileUrl({ data: { fileId: file.id } }), enabled: visible, staleTime: 540000, gcTime: 600000 });
  useEffect(() => { if (!image || !target.current) return; const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { setVisible(true); observer.disconnect(); } }); observer.observe(target.current); return () => observer.disconnect(); }, [image]);
  async function open() { setVisible(true); try { const result = await url.refetch(); if (result.data) { if (image) setLightbox(true); else window.open(result.data.url, "_blank", "noopener,noreferrer"); } else throw result.error; } catch (e) { toast.error(e instanceof Error ? e.message : "File unavailable."); } }
  return <div ref={target} className="my-2 max-w-72 rounded-lg border border-border bg-background p-2">
    {image && url.data && <Button variant="ghost" className="h-auto w-full p-0" aria-label={`Preview ${file.name}`} onClick={open}><img src={url.data.url} alt={file.name} className="max-h-40 w-full rounded object-contain" onError={() => setVisible(false)} /></Button>}
    <Button variant="ghost" className="h-auto w-full justify-start p-1" aria-label={`Open file ${file.name}`} onClick={open}>{image ? <ImageIcon /> : <FileText />}<span className="min-w-0 flex-1 text-left"><span className="block truncate text-xs font-medium">{file.name}</span><span className="text-[10px] text-muted-foreground">{(file.size / 1024).toFixed(1)} KB · {file.mime}</span></span><Download className="size-3" /></Button>
    {url.error && <p role="alert" className="text-xs text-destructive">File unavailable. Try again.</p>}
    <Dialog open={lightbox} onOpenChange={setLightbox}><DialogContent className="app-theme max-w-4xl"><DialogHeader><DialogTitle className="break-all">{file.name}</DialogTitle></DialogHeader>{url.data && <img src={url.data.url} alt={file.name} className="max-h-[75dvh] w-full object-contain" />}</DialogContent></Dialog>
  </div>;
}

export function FileComposer({ channelId, parentId, people, members, onSent, onMessage, roverHint = false }: { channelId: string; parentId?: string; people: ChatPerson[]; members: string[]; onSent: () => Promise<unknown>; onMessage?: (id: string, body: string) => void; roverHint?: boolean }) {
  const [body, setBody] = useState(""); const [files, setFiles] = useState<File[]>([]); const [busy, setBusy] = useState(false); const [progress, setProgress] = useState(0); const [error, setError] = useState(""); const [drag, setDrag] = useState(false); const input = useRef<HTMLInputElement>(null);
  function select(items: File[]) { const accepted: File[] = []; const rejected: string[] = []; for (const file of items) { const reason = fileRejection(file); if (reason) rejected.push(`${file.name}: ${reason}`); else accepted.push(file); } setError(rejected.join(" ")); setFiles(old => [...old, ...accepted]); }
  async function send() { if (busy || (!body.trim() && !files.length)) return; setBusy(true); setError(""); let sentId: string | undefined;
    try { const result = await sendMessage({ data: { channelId, ...(parentId ? { parentId } : {}), body: body.trim() || files.map(f => f.name).join(", "), mentions: mentionedIds(body, people, members) } }); if (result && typeof result === "object" && !Array.isArray(result) && typeof result["id"] === "string") sentId = result["id"]; if (!sentId) throw new Error("Message could not be attached."); const sentBody = body; setBody(""); onMessage?.(sentId, sentBody);
      for (const file of files) { setProgress(0); const ticket = await uploadFile({ data: { channelId, name: file.name, mime: file.type, size: file.size } }); await new Promise<void>((resolve, reject) => { const xhr = new XMLHttpRequest(); xhr.open("PUT", ticket.signedUrl); xhr.setRequestHeader("Content-Type", file.type); xhr.upload.onprogress = e => { if (e.lengthComputable) setProgress(Math.round(e.loaded / e.total * 100)); }; xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status}).`)); xhr.onerror = () => reject(new Error("Upload failed. Check your connection.")); xhr.send(file); }); await attachFile({ data: { messageId: sentId, path: ticket.path } }); setFiles(old => old.filter(f => f !== file)); }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send."); } finally { setBusy(false); setProgress(0); await onSent(); }
  }
  return <form aria-label={parentId ? "Thread composer" : "File composer"} className={`m-3 rounded-lg border p-2 ${drag ? "border-primary bg-accent" : "border-border"}`} onSubmit={e => { e.preventDefault(); void send(); }} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); select(Array.from(e.dataTransfer.files)); }} onPaste={e => { const pasted = Array.from(e.clipboardData.files); if (pasted.length) { e.preventDefault(); select(pasted); } }}>
    <Textarea aria-label={parentId ? "Thread reply" : "Message with files"} placeholder={parentId ? (roverHint ? "Reply… (type @Rover to ask Rover)" : "Reply…") : "Add a message…"} value={body} onChange={e => setBody(e.target.value)} maxLength={8000} disabled={busy} className="min-h-12 resize-none border-0" onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
    {files.map((f, i) => <div key={`${f.name}-${i}`} className="flex items-center gap-2 text-xs"><FileText className="size-4" /><span className="min-w-0 flex-1 truncate">{f.name}</span><Button type="button" size="icon" variant="ghost" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setFiles(old => old.filter((_, n) => n !== i))}><X /></Button></div>)}
    {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}{busy && <div role="status" className="text-xs text-muted-foreground">Uploading / sending… {progress}%<progress aria-label="Upload progress" value={progress} max={100} className="w-full" /></div>}
    <div className="flex justify-between"><input ref={input} type="file" multiple className="hidden" aria-label="Attach files" onChange={e => { select(Array.from(e.target.files ?? [])); e.target.value = ""; }} /><Button type="button" variant="ghost" size="icon" aria-label="Attach file" title="Attach file" disabled={busy} onClick={() => input.current?.click()}><Paperclip /></Button><Button size="icon" aria-label={parentId ? "Send thread reply" : "Send attachments"} disabled={busy || (!body.trim() && !files.length)}><Send /></Button></div>
  </form>;
}