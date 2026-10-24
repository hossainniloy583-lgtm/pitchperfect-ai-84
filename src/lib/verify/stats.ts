import { BUILTIN_RULES } from './rules';
export type StatCase = { id: string; user_id: string; source_id: string; verdict: string; rounds: number; status: string; author_agent: string | null; checked_at: string; decided_at: string | null };
export type StatFinding = { verification_id: string; user_id: string; rule: string; severity: string; resolved: string; resolved_at: string | null };
export function courtStats(userId: string, cases: StatCase[], findings: StatFinding[], days: number, now = Date.now()) {
  const own = cases.filter(v => v.user_id === userId && Date.parse(v.checked_at) >= now - days * 86400000);
  const ids = new Set(own.map(v => v.id));
  const fs = findings.filter(f => f.user_id === userId && ids.has(f.verification_id));
  const rate = (n: number, d: number) => d ? Math.round(100 * n / d) : 0;
  const first = new Map<string, StatCase>();
  for (const v of [...own].sort((a,b) => a.checked_at.localeCompare(b.checked_at))) if (!first.has(v.source_id)) first.set(v.source_id,v);
  const times = own.filter(v => v.decided_at).map(v => Math.max(0,(Date.parse(v.decided_at ?? '') - Date.parse(v.checked_at))/60000)).sort((a,b)=>a-b);
  const mid = Math.floor(times.length/2);
  const median = times.length ? times.length % 2 ? times[mid] ?? 0 : ((times[mid-1] ?? 0) + (times[mid] ?? 0))/2 : null;
  const groups = (list: string[]) => Object.entries(list.reduce<Record<string,number>>((a,k)=>({...a,[k]:(a[k]??0)+1}),{})).map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count);
  const dayGroups = new Map<string, StatCase[]>();
  for (const v of own) { const day=v.checked_at.slice(0,10); dayGroups.set(day,[...(dayGroups.get(day)??[]),v]); }
  return { checked: own.length, autoPassRate: rate(own.filter(v=>v.verdict==='pass').length,own.length), firstPassRate: rate([...first.values()].filter(v=>v.rounds===0 && v.verdict==='pass').length,first.size), medianMinutes: median, overruleRate: rate(fs.filter(f=>f.resolved==='overruled').length,fs.filter(f=>f.severity==='warning').length), failingRules: groups(fs.map(f=>f.rule)), authors: groups(fs.map(f=>own.find(v=>v.id===f.verification_id)?.author_agent ?? 'Unknown')), overruled: groups(fs.filter(f=>f.severity==='warning'&&f.resolved==='overruled').map(f=>f.rule)), trend: [...dayGroups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([day,vs])=>({day,rate:rate(vs.filter(v=>v.verdict==='pass').length,vs.length)})) };
}
export function suggestionRules(findings: StatFinding[], userId: string, now=Date.now()) {
  const counts = new Map<string,number>();
  for(const f of findings) if(f.user_id===userId && f.severity==='warning' && f.resolved==='overruled' && Date.parse(f.resolved_at ?? '')>=now-30*86400000) counts.set(f.rule,(counts.get(f.rule)??0)+1);
  return [...counts].filter(([rule,count])=>count>=5 && BUILTIN_RULES.some(r=>r.id===rule&&!r.locked&&r.severity==='warning')).map(([rule,count])=>({rule,count}));
}
export function writerFailures(userId: string, cases: StatCase[], findings: StatFinding[], now=Date.now()) {
  const own=cases.filter(v=>v.user_id===userId&&v.author_agent&&Date.parse(v.checked_at)>=now-14*86400000);
  const groups=new Map<string,{agent:string;rule:string;caseIds:string[];sourceIds:Set<string>}>();
  for(const f of findings.filter(f=>f.user_id===userId&&f.severity!=='info')) {
    const v=own.find(v=>v.id===f.verification_id); if(!v?.author_agent)continue;
    const key=`${v.author_agent}:${f.rule}`,g=groups.get(key)??{agent:v.author_agent,rule:f.rule,caseIds:[],sourceIds:new Set<string>()};
    if(!g.sourceIds.has(v.source_id)){g.caseIds.push(v.id);g.sourceIds.add(v.source_id);} groups.set(key,g);
  }
  return [...groups.values()].filter(g=>g.sourceIds.size>=3).map(({agent,rule,caseIds})=>({agent,rule,caseIds}));
}