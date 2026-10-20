import { useState, type ReactNode } from "react";
import { CartesianGrid, Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

export const CAT = ["var(--cat-1)", "var(--cat-2)", "var(--cat-3)", "var(--cat-4)", "var(--cat-5)"];
export const OTHER = "var(--cat-other)";
const pct = (v: number, t: number) => (t ? Math.round((v / t) * 100) : 0);

export function Card({ title, span, children, table, insight, className }: { title: string; span: string; children: ReactNode; table?: ReactNode; insight?: ReactNode; className?: string }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn("surface min-w-0 p-5", span, className)} aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {table && (
          <button type="button" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} className="rounded-md border border-border px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            {asTable ? "Chart" : "Table"}
          </button>
        )}
      </div>
      {asTable && table ? table : children}
      {insight && <p className="mt-3 text-xs text-muted-foreground">{insight}</p>}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">{children}</div>;
}

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-h-64 overflow-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">{head.map((h) => <th key={h} className="py-1.5 pr-3 font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-border last:border-0">{r.map((c, j) => <td key={j} className={cn("py-1.5 pr-3", j > 0 && "tabular-nums")}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function TipBox({ value, label }: { value: ReactNode; label: ReactNode }) {
  return (
    <span data-tip className="rounded-md border border-border bg-card px-2 py-1 text-xs">
      <strong className="tabular-nums">{value}</strong> <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

export function HBars({ items, color }: { items: { label: string; value: number; tip?: string; color?: string }[]; color?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.map((i, idx) => (
        <li key={i.label} tabIndex={0} className="dash-tip rounded focus-visible:outline-2 focus-visible:outline-ring" aria-label={`${i.label}: ${i.value}${i.tip ? `, ${i.tip}` : ""}`}>
          <TipBox value={i.value} label={i.tip ? `${i.label} · ${i.tip}` : i.label} />
          <div className="flex items-center justify-between text-xs"><span className="truncate">{i.label}</span><span className="tabular-nums text-muted-foreground">{i.value}</span></div>
          <div className="mt-1 h-2.5 rounded bg-secondary">
            <div className="dash-bar h-2.5 rounded" style={{ width: `${(i.value / max) * 100}%`, background: i.color ?? color ?? CAT[idx % 5] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Donut({ items, center }: { items: { label: string; value: number; color: string }[]; center?: ReactNode }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  const config = Object.fromEntries(items.map((i) => [i.label, { label: i.label, color: i.color }]));
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative size-36 shrink-0">
        <ChartContainer config={config} className="aspect-square size-36">
          <PieChart accessibilityLayer>
            <ChartTooltip content={({ active, payload }) => active && payload?.[0] ? <TipBox value={`${payload[0].value} (${pct(Number(payload[0].value), total)}%)`} label={String(payload[0].name)} /> : null} />
            <Pie data={items} dataKey="value" nameKey="label" innerRadius={44} outerRadius={68} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
              {items.map((i) => <Cell key={i.label} fill={i.color} />)}
            </Pie>
          </PieChart>
        </ChartContainer>
        {center != null && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{center}</div>}
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: i.color }} />
            <span className="min-w-0 flex-1 truncate">{i.label}</span>
            <span className="tabular-nums">{i.value}</span>
            <span className="w-9 text-right tabular-nums text-muted-foreground">{pct(i.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Sparkline({ values }: { values: (number | null)[] }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return <div className="h-[34px] w-[110px]" aria-hidden />;
  const W = 110, H = 34, n = Math.max(1, values.length - 1);
  const min = Math.min(...pts.map((p) => p[1])), max = Math.max(...pts.map((p) => p[1]));
  const x = (i: number) => 2 + (i / n) * (W - 4);
  const y = (v: number) => (max === min ? H / 2 : H - 3 - ((v - min) / (max - min)) * (H - 6));
  const line = pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
  const last = pts[pts.length - 1]!;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden className="text-data">
      <path d={`${line} L${x(last[0])},${H} L${x(pts[0]![0])},${H} Z`} fill="currentColor" opacity={0.08} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={x(last[0])} cy={y(last[1])} r={2.5} fill="currentColor" />
    </svg>
  );
}

export function TrendChart({ data }: { data: { week: string; added: number; contacted: number }[] }) {
  const config = { added: { label: "Added", color: "var(--cat-1)" }, contacted: { label: "Contacted", color: "var(--cat-2)" } };
  const fmt = (w: string) => new Date(w + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <>
      <div className="mb-2 flex gap-4 text-xs">
        {Object.entries(config).map(([k, c]) => <span key={k} className="flex items-center gap-1.5"><span className="h-0.5 w-3" style={{ background: c.color }} />{c.label}</span>)}
      </div>
      <ChartContainer config={config} className="aspect-auto h-[220px] w-full">
        <LineChart data={data} accessibilityLayer margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
          <XAxis dataKey="week" tickFormatter={fmt} tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} fontSize={11} />
          <ChartTooltip cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }} content={({ active, payload, label }) => active && payload?.length ? (
            <div className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs">
              {payload.map((p) => <div key={String(p.dataKey)}><strong className="tabular-nums">{p.value}</strong> <span className="text-muted-foreground">{p.dataKey === "added" ? "Added" : "Contacted"}</span></div>)}
              <div className="mt-0.5 text-muted-foreground">Week of {fmt(String(label))}</div>
            </div>
          ) : null} />
          <Line dataKey="added" stroke="var(--color-added)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="contacted" stroke="var(--color-contacted)" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
    </>
  );
}

const HEAT = ["var(--heat-0)", "var(--heat-1)", "var(--heat-2)", "var(--heat-3)", "var(--heat-4)", "var(--heat-5)", "var(--heat-6)"];
export function Heatmap({ days }: { days: { date: string; total: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  const level = (v: number) => (v === 0 ? 0 : Math.min(6, Math.ceil((v / max) * 6)));
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, w) => days.slice(w * 7, w * 7 + 7));
  const labels = ["Mon", "", "Wed", "", "Fri", "", "Sun"];
  return (
    <div className="overflow-x-auto">
      <div className="flex gap-1">
        <div className="flex flex-col gap-1 pr-1 font-mono text-[10px] text-muted-foreground">{labels.map((l, i) => <span key={i} className="h-3.5 leading-[14px]">{l}</span>)}</div>
        {weeks.map((w, wi) => (
          <div key={wi} className="flex flex-col gap-1">
            {w.map((d) => (
              <span key={d.date} tabIndex={0} aria-label={`${d.date}: ${d.total} events`} className="dash-tip block size-3.5 rounded-[3px] focus-visible:outline-2 focus-visible:outline-ring" style={{ background: HEAT[level(d.total)] }}>
                <TipBox value={d.total} label={new Date(d.date + "T00:00:00Z").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} />
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-1 text-[10px] text-muted-foreground">Less {HEAT.map((c) => <span key={c} className="size-3 rounded-[3px]" style={{ background: c }} />)} More</div>
    </div>
  );
}
