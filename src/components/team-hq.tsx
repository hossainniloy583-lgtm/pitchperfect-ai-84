import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { ArrowUp, Bot, Lock, Pencil, Pin, Plus, Trash2, X, Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "./app-shell";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Textarea } from "./ui/textarea";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { AGENTS, useAgentIdentities } from "@/lib/agents/registry";
import { ACTIONS, LEVELS, effectiveLevel, lockReason, type Level } from "@/lib/agents/guardrails";
import { getTeamHQ, saveTeamRules, saveAgentNote, deleteAgentNote, decideAgentAction } from "@/lib/team.functions";
import { getPlaybooks } from "@/lib/playbooks.functions";
import { createMission, getMission, controlMission, sendMissionMessage, artifactAction, tickMission } from "@/lib/agents.functions";
import { AgentStudio } from "./agent-studio";
import { CustomAgentsPanel } from "./custom-agents-panel";
import { ChannelsPanel } from "./channels-panel";
import { PlaybooksPanel } from "./playbooks-panel";
import { setCustomAgents } from "@/lib/agents/identity";
import { cn } from "@/lib/utils";
import {RoutinesPanel,DailyBrief,TrippedRoutines} from "./routines-panel";
import {CourtQueue} from './court-shared';
type HQ = Awaited<ReturnType<typeof getTeamHQ>>;
const descriptions: Record<string,string> = {research:"Read and analyze Rover records",web_search:"Research public web sources",site_check:"Check a company's website",draft_create:"Prepare a draft inside Rover",note_write:"Remember a preference in a notebook",stage_suggest:"Suggest a pipeline next step",stage_change:"Change a prospect's pipeline stage",record_create:"Create sourced prospect records",task_create:"Create an internal reminder",contact_reveal:"Look up a contact; costs credits",send_message:"Send a message outside Rover",delete_data:"Delete stored records",spend_credits:"Use billable Rover credits",external_post:"Publish content outside Rover"};
export function TeamHQ() {
  const [tab,setTab]=useState("HQ");
  const load=useServerFn(getTeamHQ), rules=useServerFn(saveTeamRules);
  const {data,error,isLoading}=useQuery({queryKey:["team-hq"],queryFn:()=>load(),refetchInterval:5000});
  const qc=useQueryClient();
  const refresh=()=>qc.invalidateQueries({queryKey:["team-hq"]});
  async function pause(value:boolean){try{await rules({data:{paused:value}});await refresh();}catch(e){toast.error((e as Error).message);}}
  return <AppShell title="Team HQ" subtitle="Rover Lead and your sales team" actions={<label className={cn("flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm",data?.settings.paused&&"bg-warning/10 text-warning")}><span>Pause all agents</span><Switch aria-label="Pause all agents" checked={data?.settings.paused??false} disabled={!data} onCheckedChange={pause}/></label>}>
    {error?<p role="alert" className="text-destructive">{error.message}</p>:isLoading?<div className="h-52 animate-pulse rounded-2xl bg-muted"/>:data&&<>
      <div className={cn("team-hq space-y-6",data.settings.paused&&"team-paused")}>
        <Roster data={data}/>
        <div role="tablist" aria-label="Team views" className="flex flex-wrap gap-2 border-b border-border pb-3">{["HQ","Routines","Playbooks","Channels","Rules","Manage agents"].map(t=><Button key={t} role="tab" aria-selected={tab===t} variant={tab===t?"default":"ghost"} onClick={()=>setTab(t)}>{t}</Button>)}</div>
        {tab==="HQ"?<div className="grid gap-6 min-[1100px]:grid-cols-[minmax(0,1fr)_300px]"><div className="min-w-0 space-y-4"><DailyBrief/><LeadChat data={data}/></div><div className="space-y-6"><TrippedRoutines/><Approvals data={data}/><CourtQueue/><section className="surface p-5"><h2 className="font-semibold">Activity</h2><div className="mt-4 max-h-96 overflow-y-auto space-y-4">{!data.traces.length&&<p className="text-sm text-muted-foreground">No agent activity today.</p>}{data.traces.map(t=><Activity key={t.id} trace={t} routine={data.missions.find(m=>m.id===t.mission_id)?.title.startsWith("Routine:")}/>)}</div></section><section className="surface p-5"><h2 className="font-semibold">Usage today</h2><p className="mt-4 text-2xl font-semibold">{data.usage.today}<span className="text-sm text-muted-foreground"> / {data.settings.daily} AI steps</span></p><progress aria-label="AI steps today" value={data.usage.today} max={Math.max(1,data.settings.daily)} className="mt-3 w-full accent-primary"/><p className="mt-2 text-sm text-muted-foreground">{data.usage.credits} credits spent · {data.usage.month} / {data.settings.monthly} steps this month</p></section></div></div>:tab==="Routines"?<RoutinesPanel/>:tab==="Playbooks"?<PlaybooksPanel customAgents={data.customAgents} missions={data.missions}/>:tab==="Channels"?<ChannelsPanel/>:tab==="Rules"?<Rules data={data}/>:<div className="space-y-8"><AgentStudio/><CustomAgentsPanel/><Notebooks data={data}/></div>}
      </div>
    </>}
  </AppShell>;
}
function Roster({data}:{data:HQ}) {
  const resolve=useAgentIdentities();
  useEffect(()=>{setCustomAgents(data.customAgents);},[data.customAgents]);
  const ids=[...Object.keys(AGENTS),...data.customAgents.map(c=>`custom:${c.slug}`)];
  return <div className="flex gap-3 overflow-x-auto pb-2" aria-label="Live agent roster">{ids.map(id=>{
    const a=resolve(id), task=data.tasks.find(t=>t.agent===id&&t.status==="running")??data.tasks.find(t=>t.agent===id);
    const m=data.missions.find(m=>m.id===task?.mission_id);
    const waiting=data.artifacts.some(x=>x.agent===id)||data.approvals.some(x=>x.task_id===task?.id);
    const state=data.settings.paused||!a.enabled?"Paused":m?.status==="budget_reached"?"Budget reached":waiting||m?.status==="waiting_approval"?"Waiting on you":task?.status==="running"?"Working":"Idle";
    const anim=state==="Working"?"working":state==="Waiting on you"?"waiting":state==="Paused"?"paused":undefined;
    return <div key={id} className="flex w-52 shrink-0 items-start gap-3 rounded-2xl border border-border bg-card p-3"><div className="mini-rover" data-agent={id} data-state={anim} style={id.startsWith("custom:")?{background:`color-mix(in oklab, ${a.color} 12%, var(--card))`,color:a.color}:undefined}>{a.avatarUrl?<img src={a.avatarUrl} alt={a.name} className="size-9 rounded-lg object-cover"/>:<Bot className="size-6"/>}</div><div className="min-w-0"><p className="truncate text-sm font-medium">{a.name}</p><p className="truncate text-[11px] text-muted-foreground" title={a.role}>{a.role}</p><p className={cn("mt-2 flex items-center gap-1.5 font-mono text-[10px]",state==="Waiting on you"||state==="Budget reached"?"text-warning":"text-muted-foreground")}><span className={cn("size-1.5 rounded-full bg-current",state==="Working"&&"motion-safe:animate-pulse")}/>{state}</p><p className="mt-1 truncate text-[11px] text-muted-foreground" title={task?.instruction}>Now doing: {state==="Working"?(m?.title.startsWith("Routine:")?m.title:task?.instruction):"—"}</p></div></div>;
  })}</div>;
}
function LeadChat({data}:{data:HQ}) {
  const accounts=data.missions.filter(m=>!m.prospect_id),[selected,setSelected]=useState<string>(),[text,setText]=useState(""),[busy,setBusy]=useState(false),[playbookId,setPlaybookId]=useState<string>();
  useEffect(()=>{const mission=new URLSearchParams(window.location.search).get("mission");if(mission)setSelected(mission);},[]);
  const id=selected??accounts[0]?.id;
  const tick=useServerFn(tickMission);
  const get=useServerFn(getMission),create=useServerFn(createMission),send=useServerFn(sendMissionMessage),control=useServerFn(controlMission),loadPlaybooks=useServerFn(getPlaybooks);
  const {data:room}=useQuery({queryKey:["hq-mission",id],queryFn:()=>id?get({data:{id}}):null,enabled:!!id,refetchInterval:3000});
  const {data:playbooks}=useQuery({queryKey:["playbooks"],queryFn:()=>loadPlaybooks()});
  const activePlaybooks=(playbooks?.playbooks??[]).filter(p=>!p.archived);
  const slashOpen=text.startsWith("/");
  const QUICK_ASKS=["Who should I follow up today?","Summarize this week","What did you do overnight?"];
  const qc=useQueryClient(),resolve=useAgentIdentities();
  useEffect(()=>{
    if(!id||room?.mission.status!=="running"||data.settings.paused)return;
    let live=true;
    const advance=async()=>{try{await tick({data:{id}});if(live){await qc.invalidateQueries({queryKey:["hq-mission",id]});await qc.invalidateQueries({queryKey:["team-hq"]});}}catch{ /* server reports errors in the mission */ }};
    void advance();
    const timer=setInterval(()=>{void advance();},15000);
    return ()=>{live=false;clearInterval(timer);};
  },[id,room?.mission.status,data.settings.paused,qc,tick]);
  async function submit(){if(!text.trim()||busy)return;setBusy(true);try{
    if(id)await send({data:{id,text}});else{const r=await create({data:{prospectId:null,goal:text,kind:"mission",...(playbookId?{playbookId}:{})}});setSelected(r.id);}
    setText("");setPlaybookId(undefined);await qc.invalidateQueries({queryKey:["team-hq"]});await qc.invalidateQueries({queryKey:["hq-mission"]});
  }catch(e){toast.error((e as Error).message);}finally{setBusy(false);}}
  async function plan(action:"start"|"stop"|"resume"){if(!id)return;try{await control({data:{id,action}});await qc.invalidateQueries({queryKey:["hq-mission"]});}catch(e){toast.error((e as Error).message);}}
  return <section className="surface flex min-w-0 flex-col overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5"><h2 className="font-semibold">{resolve("lead").name}</h2><div className="flex items-center gap-2"><select aria-label="Mission history" className="max-w-48 rounded-md border border-border bg-card p-2 text-xs" value={id??""} onChange={e=>setSelected(e.target.value)}><option value="">New conversation</option>{accounts.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select><Button size="icon" variant="ghost" title="New mission" aria-label="New mission" onClick={()=>{setSelected("");}}><Plus className="size-4"/></Button></div></div>
    <div className="h-[520px] overflow-y-auto p-5 space-y-5" aria-live="polite">{!room&&<div className="flex h-full flex-col justify-center gap-4"><Bot className="size-8 text-primary"/><h3 className="text-xl font-semibold">What needs your team today?</h3><div className="space-y-2">{["Who should I follow up today?","Summarize this week","Find 10 cafés in Gulshan that need social media and prepare outreach"].map(t=><Button key={t} variant="outline" className="h-auto w-full justify-start whitespace-normal py-3 text-left" onClick={()=>setText(t)}>{t}</Button>)}</div></div>}
      {room?.messages.map(m=><div key={m.id} className={cn("text-sm",m.agent==="user"?"ml-6 rounded-lg bg-muted p-3":"")}><p className="mb-1 font-mono text-[10px] text-muted-foreground">{m.agent==="user"?"You":resolve(m.agent).name}</p><div className="space-y-2 break-words"><ReactMarkdown>{m.content}</ReactMarkdown></div>{Array.isArray((m.meta as {citations?:unknown})?.citations)&&<div className="mt-2 flex flex-wrap gap-2">{((m.meta as {citations:{id:string;label:string}[]}).citations).map(c=><Link key={c.id} to="/prospects/$id" params={{id:c.id}} className="text-xs text-primary underline">{c.label}</Link>)}</div>}{m.agent!=="user"&&m.agent!=="lead"&&<p className="mt-2 text-[11px] text-muted-foreground">Lead → {resolve(m.agent).name}</p>}</div>)}
      {room?.sources.map(s=>s.url&&<a key={s.id} href={s.url} target="_blank" rel="noreferrer" className="block text-xs text-primary underline">{s.claim}</a>)}
      {busy&&<p className="text-sm text-muted-foreground">Rover Lead is thinking…</p>}
    </div>
    {room?.mission.status==="awaiting_plan"&&<div className="border-t border-border bg-accent/40 p-4"><p className="text-sm font-medium">Mission plan awaiting your approval</p><ol className="my-3 space-y-2 text-sm">{room.tasks.map((t,i)=><li key={t.id}><label className="text-xs text-muted-foreground">{i+1}. {resolve(t.agent).name}<Textarea aria-label={`Plan step ${i+1}`} defaultValue={t.instruction} maxLength={1500} onBlur={async e=>{if(!id||e.target.value===t.instruction)return;try{await control({data:{id,action:"edit_plan",steps:room.tasks.map(x=>({agent:x.agent,instruction:x.id===t.id?e.target.value:x.instruction}))}});await qc.invalidateQueries({queryKey:["hq-mission"]});}catch(error){toast.error((error as Error).message);}}}/></label></li>)}</ol><div className="flex gap-2"><Button onClick={()=>plan("start")} disabled={data.settings.paused}>Approve plan</Button><Button variant="outline" onClick={()=>plan("stop")}>Reject</Button></div></div>}
    {room&&["paused","budget_reached","needs_input"].includes(room.mission.status)&&<div className="border-t border-border p-4"><p className="mb-2 text-sm text-warning">{room.mission.status==="budget_reached"?"Budget reached":room.mission.status==="paused"?"Paused":"Needs your input"}</p><Button size="sm" disabled={data.settings.paused} onClick={()=>plan("resume")}>Continue</Button></div>}
    {playbookId&&<div className="flex items-center gap-2 border-t border-border px-4 pt-3 text-xs"><Badge variant="secondary">Playbook: {activePlaybooks.find(p=>p.id===playbookId)?.name}</Badge><Button size="icon" variant="ghost" aria-label="Remove playbook" onClick={()=>setPlaybookId(undefined)}><X className="size-3.5"/></Button></div>}
    <form className="relative flex items-end gap-2 border-t border-border p-4" onSubmit={e=>{e.preventDefault();submit();}}>
      {slashOpen&&<div role="listbox" aria-label="Commands" className="absolute bottom-full left-4 right-4 mb-2 max-h-64 overflow-y-auto rounded-xl border border-border bg-card p-2 shadow-lg">
        {activePlaybooks.map(p=><button key={p.id} type="button" role="option" aria-selected={playbookId===p.id} className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted" onClick={()=>{setPlaybookId(p.id);setText("");}}>Use playbook: <span className="font-medium">{p.name}</span></button>)}
        {Object.values(AGENTS).filter(a=>a.id!=="lead").map(a=><button key={a.id} type="button" role="option" aria-selected={false} className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted" onClick={()=>setText(`@${a.short} `)}>@{a.short} <span className="text-muted-foreground">· {a.role}</span></button>)}
        {data.customAgents.filter(c=>c.enabled).map(c=><button key={c.slug} type="button" role="option" aria-selected={false} className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted" onClick={()=>setText(`@${c.slug} `)}>@{c.slug} <span className="text-muted-foreground">· {c.role}</span></button>)}
        {QUICK_ASKS.map(q=><button key={q} type="button" role="option" aria-selected={false} className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted" onClick={()=>setText(q)}>{q}</button>)}
      </div>}
      <Textarea aria-label="Message Rover Lead" placeholder="Ask Rover Lead… (/ for commands)" value={text} maxLength={1500} onChange={e=>setText(e.target.value)} className="min-h-14 resize-none"/><Button type="submit" size="icon" className="size-12 shrink-0" aria-label="Send to Rover Lead" disabled={busy||text.trim().length<2||data.settings.paused}><ArrowUp className="size-4"/></Button></form>
  </section>;
}
function Approvals({data}:{data:HQ}) {
  const action=useServerFn(artifactAction),decide=useServerFn(decideAgentAction),control=useServerFn(controlMission),qc=useQueryClient();
  const [editing,setEditing]=useState<string>(),[body,setBody]=useState(""),[rejecting,setRejecting]=useState<string>(),[reason,setReason]=useState("");
  async function run(fn:()=>Promise<unknown>){try{await fn();await qc.invalidateQueries({queryKey:["team-hq"]});setEditing(undefined);setRejecting(undefined);setReason("");}catch(e){toast.error((e as Error).message);}}
  const rejectBox=(id:string,fn:(reason:string)=>Promise<unknown>)=>rejecting===id?<div className="mt-2 space-y-2"><Input aria-label="Rejection reason (optional)" placeholder="Why? (optional — the agent learns from this)" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/><div className="flex gap-1"><Button size="sm" variant="destructive" onClick={()=>run(()=>fn(reason))}>Confirm reject</Button><Button size="sm" variant="ghost" onClick={()=>{setRejecting(undefined);setReason("");}}>Cancel</Button></div></div>:null;
  const plans=data.missions.filter(m=>m.status==="awaiting_plan");
  return <section className="surface p-5"><h2 className="font-semibold">Waiting on you <span className="text-muted-foreground">{data.artifacts.length+data.approvals.length+plans.length}</span></h2><div className="mt-4 max-h-[520px] space-y-4 overflow-y-auto">{!data.artifacts.length&&!data.approvals.length&&!plans.length&&<p className="text-sm text-muted-foreground">No decisions waiting.</p>}
    {plans.map(m=><div key={m.id} className="border-b border-border pb-3"><p className="text-sm font-medium">{m.title}</p><p className="text-xs text-warning">Plan approval</p><div className="mt-2 flex gap-2"><Button size="sm" disabled={data.settings.paused} onClick={()=>run(()=>control({data:{id:m.id,action:"start"}}))}>Approve</Button><Button size="sm" variant="outline" onClick={()=>run(()=>control({data:{id:m.id,action:"stop"}}))}>Reject</Button></div></div>)}
  </div></section>;
}
function MissionLink({mission}:{mission:HQ["missions"][number] | undefined}) {return mission?.prospect_id?<Link className="mt-2 block text-xs text-primary underline" to="/prospects/$id/agents/$missionId" params={{id:mission.prospect_id,missionId:mission.id}}>Open mission</Link>:null;}
function Activity({trace:t,routine}:{trace:HQ["traces"][number];routine?:boolean|undefined}) {const resolve=useAgentIdentities();return <details id={`trace-${t.id}`} className="text-xs"><summary className="cursor-pointer"><span className="font-mono text-[10px] text-muted-foreground">{new Date(t.started_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</span><p className="mt-1 font-medium">{routine&&<span className="text-primary">Routine · </span>}{resolve(t.agent).name} · {(t.action_type??t.tool).replaceAll("_"," ")}</p><p className="text-muted-foreground">{t.guard_decision??t.result}</p></summary><p className="mt-2 break-all text-muted-foreground">{t.decision} · {t.rule}</p><a href={`#trace-${t.id}`} className="text-primary underline">Trace</a></details>;}
function Rules({data}:{data:HQ}) {
  const save=useServerFn(saveTeamRules),qc=useQueryClient(),[daily,setDaily]=useState(String(data.settings.daily)),[monthly,setMonthly]=useState(String(data.settings.monthly));
  async function write(d:{paused?:boolean;autonomy?:Record<typeof ACTIONS[number],Level>;daily?:number;monthly?:number}){try{await save({data:d});await qc.invalidateQueries({queryKey:["team-hq"]});toast.success("Rules saved");}catch(e){toast.error((e as Error).message);}}
  return <div className="space-y-6"><section className="surface overflow-hidden"><div className="border-b border-border p-5"><h2 className="font-semibold">Autonomy rules</h2></div>{ACTIONS.map(a=>{const lock=lockReason(a);return <div key={a} className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 last:border-0"><div className="min-w-0"><p className="text-sm font-medium">{descriptions[a]}</p>{lock&&<p className="mt-1 flex items-start gap-1 text-xs text-muted-foreground"><Lock className="mt-0.5 size-3 shrink-0"/>{lock}</p>}</div><div role="group" aria-label={`${a} autonomy`} className="flex shrink-0 rounded-md border border-border p-0.5">{LEVELS.map(level=><Button key={level} size="sm" variant={effectiveLevel(a,data.settings.autonomy)===level?"default":"ghost"} className="px-2 text-xs" disabled={a==="delete_data"||(!!lock&&["auto","auto_notify"].includes(level))} aria-pressed={effectiveLevel(a,data.settings.autonomy)===level} onClick={()=>write({autonomy:{...Object.fromEntries(ACTIONS.map(x=>[x,effectiveLevel(x,data.settings.autonomy)])),[a]:level} as Record<typeof ACTIONS[number],Level>})}>{level==="auto_notify"?"Auto + notify":level==="auto"?"Auto":level==="ask"?"Ask":"Never"}</Button>)}</div></div>;})}</section><section className="surface p-5"><h2 className="font-semibold">AI step budgets</h2><div className="mt-4 flex flex-wrap items-end gap-4"><label className="text-sm">Daily cap<Input aria-label="Daily AI cap" type="number" min={0} value={daily} onChange={e=>setDaily(e.target.value)} className="mt-2 w-36"/></label><label className="text-sm">Monthly cap<Input aria-label="Monthly AI cap" type="number" min={0} value={monthly} onChange={e=>setMonthly(e.target.value)} className="mt-2 w-36"/></label><Button onClick={()=>write({daily:Number(daily),monthly:Number(monthly)})}>Save caps</Button></div><p className="mt-3 text-xs text-muted-foreground">Monthly default: 30 × your plan's daily cap. Caps cannot exceed your plan allowance.</p></section></div>;
}
function Notebooks({data}:{data:HQ}) {
  const resolve=useAgentIdentities(),save=useServerFn(saveAgentNote),del=useServerFn(deleteAgentNote),rules=useServerFn(saveTeamRules),qc=useQueryClient();
  const [agent,setAgent]=useState("lead"),[body,setBody]=useState(""),[id,setId]=useState<string>();
  async function run(fn:()=>Promise<unknown>){try{await fn();await qc.invalidateQueries({queryKey:["team-hq"]});setBody("");setId(undefined);}catch(e){toast.error((e as Error).message);}}
  const notes=data.notes.filter(n=>n.agent_id===agent);
  const learningOff=(data.settings.learning_off as string[]).includes(agent);
  const agentIds=[...Object.keys(AGENTS),...data.customAgents.map(c=>`custom:${c.slug}`)];
  return <section className="surface p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Notebook · {notes.length}/50</h2><div className="flex items-center gap-4"><label className="flex items-center gap-2 text-sm">Learning <Switch aria-label="Learning on or off" checked={!learningOff} onCheckedChange={v=>run(()=>rules({data:{learning_off:v?(data.settings.learning_off as string[]).filter(x=>x!==agent):[...(data.settings.learning_off as string[]),agent]}}))}/></label><select aria-label="Agent notebook" value={agent} onChange={e=>{setAgent(e.target.value);setId(undefined);setBody("");}} className="rounded-md border border-border bg-card p-2 text-sm">{agentIds.map(a=><option key={a} value={a}>{resolve(a).name}</option>)}</select></div></div><div className="mt-4 flex items-end gap-2"><Textarea aria-label="Notebook note" maxLength={500} value={body} onChange={e=>setBody(e.target.value)} placeholder="A preference or decision…"/><Button disabled={!body.trim()} onClick={()=>run(()=>save({data:{id,agent_id:agent,body,pinned:notes.find(n=>n.id===id)?.pinned??false}}))}>{id?"Save":"Add note"}</Button></div><p className="mt-1 font-mono text-[10px] text-muted-foreground">{body.length}/500</p><div className="mt-4 divide-y divide-border">{!notes.length&&<p className="py-4 text-sm text-muted-foreground">No notes for this agent.</p>}{notes.map(n=><div key={n.id} className="flex items-start gap-2 py-3"><div className="min-w-0 flex-1"><p className="whitespace-pre-wrap text-sm">{n.body}</p><p className="mt-1 font-mono text-[10px] text-muted-foreground">{n.source}{n.source==="learned"&&n.learned_from_kind?` · learned from ${n.learned_from_kind}`:""} · {new Date(n.updated_at).toLocaleDateString()}</p></div><Button size="icon" variant={n.pinned?"secondary":"ghost"} aria-label={n.pinned?"Unpin note":"Pin note"} onClick={()=>run(()=>save({data:{id:n.id,agent_id:agent,body:n.body,pinned:!n.pinned}}))}><Pin className="size-3.5"/></Button><Button size="icon" variant="ghost" aria-label="Edit note" onClick={()=>{setId(n.id);setBody(n.body);}}><Pencil className="size-3.5"/></Button><Button size="icon" variant="ghost" aria-label="Delete note" onClick={()=>run(()=>del({data:{id:n.id}}))}><Trash2 className="size-3.5"/></Button></div>)}</div></section>;
}