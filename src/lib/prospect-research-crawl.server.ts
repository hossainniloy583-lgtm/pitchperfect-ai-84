import { Parser } from "htmlparser2";
import { safeFetchHtml, dohResolve, type Resolver } from "./link-preview.server";
import { checkPreviewUrl, isBlockedAddress } from "./link-safety";
import { isPublicWebUrl } from "./scrape.server";
import { robotsAllowed, selectResearchPages, type ResearchPage } from "./prospect-research";

export type CrawlDependencies = { fetcher?: typeof fetch; resolve?: Resolver; now?: () => number };
export function parseResearchHtml(html: string) {
  let ignored = 0, inTitle = false; const parts: string[] = [], hrefs: string[] = []; let title = "", date: string | null = null;
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (["script","style","noscript"].includes(tag)) ignored++;
      if (tag === "title") inTitle = true;
      if (tag === "a" && attrs["href"]) hrefs.push(attrs["href"]);
      const rawDate = tag === "time" ? attrs["datetime"] : tag === "meta" && /^(article:published_time|date|datepublished)$/i.test(attrs["property"] ?? attrs["name"] ?? "") ? attrs["content"] : null;
      if (rawDate && Number.isFinite(Date.parse(rawDate)) && !date) date = new Date(rawDate).toISOString();
    },
    ontext(text) { if (!ignored) { parts.push(text); if (inTitle) title += text; } },
    onclosetag(tag) { if (["script","style","noscript"].includes(tag)) ignored = Math.max(0,ignored-1); if (tag === "title") inTitle = false; },
  }, { decodeEntities: true });
  parser.end(html);
  return { title: title.trim().slice(0,200), text: parts.join(" ").replace(/\s+/g," ").trim().slice(0,12000), hrefs, source_date: date };
}

async function fetchRobots(root: URL, deps: CrawlDependencies, budget: number) {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), Math.min(12000,budget));
  try {
    let current = new URL("/robots.txt",root);
    for (let hop=0;hop<4;hop++) {
      const checked = checkPreviewUrl(current);
      if (!checked.ok || !isPublicWebUrl(current) || current.hostname !== root.hostname) throw new Error("Robots address refused");
      const ips = checked.literal ? [current.hostname] : await (deps.resolve ?? dohResolve)(current.hostname,controller.signal);
      if (!ips.length || ips.some(isBlockedAddress)) throw new Error("Robots address refused");
      const response = await (deps.fetcher ?? fetch)(current,{redirect:"manual",signal:controller.signal,headers:{"User-Agent":"Rover-AI/1.0"}});
      if (response.status>=300 && response.status<400) { const location=response.headers.get("location"); await response.body?.cancel(); if (!location) throw new Error("Robots unavailable"); current=new URL(location,current); continue; }
      if (response.status===404 || response.status===410) { await response.body?.cancel(); return ""; }
      if (!response.ok) { await response.body?.cancel(); throw new Error("Robots unavailable; research stopped"); }
      const reader=response.body?.getReader(); if(!reader) return "";
      const decoder=new TextDecoder(); let text=""; let bytes=0;
      try { while(bytes<64000) { const {done,value}=await reader.read(); if(done) break; const part=value.slice(0,64000-bytes); bytes+=part.length; text+=decoder.decode(part,{stream:true}); } return text; } finally { await reader.cancel().catch(()=>undefined); }
    }
    throw new Error("Robots redirects exceeded");
  } finally { clearTimeout(timer); }
}

/** Static only: no renderer is claimed. Budget includes robots, DNS, redirects and response bodies. */
export async function crawlResearch(home: string, internalLimit: number, deps: CrawlDependencies = {}) {
  const root=new URL(home); if(!isPublicWebUrl(root) || !checkPreviewUrl(root).ok) throw new Error("Website address refused (SSRF protection)");
  const now=deps.now ?? Date.now; const start=now(); const robots=await fetchRobots(root,deps,45000);
  const pages: ResearchPage[]=[]; const failures: Array<{url:string;reason:string}>=[];
  let queue=[root.toString()];
  for(let i=0;i<queue.length && pages.length<internalLimit+1;i++) {
    const url=queue[i]!; const left=45000-(now()-start); if(left<=0) { failures.push({url,reason:"45 second crawl budget reached"}); break; }
    if(!robotsAllowed(robots,url)) { failures.push({url,reason:"Blocked by robots.txt"}); continue; }
    const pageStart=now();
    const result=await safeFetchHtml(url,{...deps,timeoutMs:Math.min(12000,left),maxBytes:400000,userAgent:"Rover-AI/1.0",allowUrl: target => isPublicWebUrl(target) && target.hostname===root.hostname && robotsAllowed(robots,target.toString())});
    if(!result.ok) { failures.push({url,reason:result.reason}); continue; }
    const parsed=parseResearchHtml(result.html);
    if(pages.some(p=>p.url===result.url)) continue;
    pages.push({url:result.url,fetched_at:new Date(now()).toISOString(),source_date:parsed.source_date,title:parsed.title,text:parsed.text,html:result.html,elapsed_ms:now()-pageStart,rendered:false});
    if(i===0) queue=[url,...selectResearchPages(root.toString(),parsed.hrefs,internalLimit)];
  }
  if(!pages.length) throw new Error("No permitted pages could be read; no credits charged");
  return { pages, failures };
}
