import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { TaskRow } from "@/lib/work.functions";
import { bucketCalendarTasks, calendarViewDates, shiftCalendarAnchor, todayInTimezone, userTimezone, type CalendarMode, type UiStatus } from "@/lib/work-ui";

const tones: Record<string, string> = {
  gray: "border-muted-foreground", blue: "border-primary", amber: "border-warning",
  green: "border-success", red: "border-destructive", violet: "border-chart-5",
};
function dateValue(day: string) { return new Date(`${day}T12:00:00Z`); }
function dayName(day: string, format: "short" | "long" = "short") { return new Intl.DateTimeFormat(undefined, { weekday: format, timeZone: "UTC" }).format(dateValue(day)); }
function monthDay(day: string) { return Number(day.slice(8)); }

export function WorkspaceCalendar({ rows, statuses, canWrite, onOpen, onMoveDate }: {
  rows: TaskRow[]; statuses: UiStatus[]; canWrite: boolean;
  onOpen: (id: string) => void; onMoveDate: (id: string, dueDate: string) => unknown;
}) {
  const timezone = userTimezone();
  const today = todayInTimezone(timezone);
  const [mode, setMode] = useState<CalendarMode>("month");
  const [anchor, setAnchor] = useState(today);
  const days = useMemo(() => calendarViewDates(anchor, mode), [anchor, mode]);
  const { byDate, noDate } = useMemo(() => bucketCalendarTasks(rows, days), [rows, days]);
  // Mobile agenda lists only days with tasks, plus today, instead of every empty grid cell.
  const agendaDays = useMemo(() => days.filter(day => day === today || (byDate[day]?.length ?? 0) > 0), [days, byDate, today]);
  const title = new Intl.DateTimeFormat(undefined, mode === "month" ? { month: "long", year: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(dateValue(anchor));

  function taskCard(task: TaskRow) {
    const status = statuses.find(item => item.id === task.status_id);
    return <article key={task.id} draggable={canWrite} onDragStart={event => { event.dataTransfer.setData("text/task-id", task.id); event.dataTransfer.effectAllowed = "move"; }} className={`rounded border border-border border-l-4 bg-card px-2 py-1.5 ${tones[status?.color ?? "gray"] ?? tones["gray"]}`}>
      <button type="button" className="w-full text-left text-xs font-medium break-words hover:text-primary focus-visible:text-primary" onClick={() => onOpen(task.id)}>{task.title}</button>
    </article>;
  }
  function dayCell(day: string, mobile = false) {
    const tasks = byDate[day] ?? [];
    return <section key={day} aria-label={`${dayName(day, "long")}, ${day}`} onDragOver={event => { if (canWrite) event.preventDefault(); }} onDrop={event => { event.preventDefault(); if (!canWrite) return; const id = event.dataTransfer.getData("text/task-id"); if (id) void onMoveDate(id, day); }} className={mobile ? "border-b border-border py-3" : "min-h-32 border-r border-b border-border p-1.5 last:border-r-0"}>
      <header className={mobile ? "mb-2 flex items-baseline gap-2" : "mb-1 flex items-center justify-between"}><span className={`text-xs font-medium ${day === today ? "text-primary" : "text-muted-foreground"}`}>{mobile ? dayName(day, "long") : dayName(day)}</span><time dateTime={day} className={`text-xs ${day === today ? "rounded bg-primary px-1.5 py-0.5 text-primary-foreground" : ""}`}>{mobile ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(dateValue(day)) : monthDay(day)}</time></header>
      <div className="space-y-1">{tasks.map(taskCard)}</div>
      {mobile && !tasks.length && <p className="text-xs text-muted-foreground">No tasks due</p>}
    </section>;
  }

  return <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_240px]">
    <div className="min-w-0 overflow-hidden rounded-lg border border-border">
      <header className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <div className="flex items-center gap-1"><Button variant="outline" size="icon" aria-label={`Previous ${mode}`} onClick={() => setAnchor(current => shiftCalendarAnchor(current, mode, -1))}><ChevronLeft /></Button><Button variant="outline" size="sm" onClick={() => setAnchor(today)}>Today</Button><Button variant="outline" size="icon" aria-label={`Next ${mode}`} onClick={() => setAnchor(current => shiftCalendarAnchor(current, mode, 1))}><ChevronRight /></Button></div>
        <h3 className="order-first min-w-0 basis-full truncate text-sm font-semibold sm:order-none sm:basis-auto sm:flex-1">{title}</h3>
        <Tabs value={mode} onValueChange={value => setMode(value as CalendarMode)}><TabsList><TabsTrigger value="month">Month</TabsTrigger><TabsTrigger value="week">Week</TabsTrigger></TabsList></Tabs>
      </header>
      <div className="hidden md:block"><div className="grid grid-cols-7">{days.map(day => dayCell(day))}</div></div>
      <div className="px-4 md:hidden"><div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CalendarDays className="size-4" />Agenda</div>{agendaDays.map(day => dayCell(day, true))}{!agendaDays.length && <p className="pb-4 text-sm text-muted-foreground">No tasks due in this {mode}.</p>}</div>
    </div>
    <aside aria-label="Tasks without a due date" className="rounded-lg border border-border p-3 xl:mt-0"><div className="mb-3 flex items-center gap-2"><Inbox className="size-4 text-muted-foreground" /><h3 className="text-sm font-semibold">No date</h3><span className="text-xs text-muted-foreground">{noDate.length}</span></div><div className="space-y-2">{noDate.map(taskCard)}{!noDate.length && <p className="text-xs text-muted-foreground">Every task has a due date.</p>}</div></aside>
  </div>;
}
