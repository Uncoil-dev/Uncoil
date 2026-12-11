"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatCost, formatDuration, relativeTime } from "@/components/dashboard/tracing/format";
import { bucketToRunsHref } from "@/lib/tracing-href";
import { dayColumns, lastDayChange, todoItems, type HomeBucket, type HomeGroup, type TodoItem } from "./home-summary";
import { label, panel, percentText, primary, secondary, type HomeData, type TracingLink } from "./home-parts";

const SQUARES_PER_COLUMN_ROW = 12;
const MAX_ROWS = 22;

/** One square per run (or per N runs on busy projects), stacked in day columns; failed runs are red. A column opens that day in Tracing. */
export function RunWall({ data, bars, projectId }: { data: HomeData | null; bars: HomeBucket[]; projectId: string }) {
  const days = dayColumns(bars).slice(-14);
  const busiest = Math.max(1, ...days.map((d) => d.traces));
  const per = Math.max(1, Math.ceil(busiest / (SQUARES_PER_COLUMN_ROW * MAX_ROWS)));
  const s = data?.stats;
  const scroller = useRef<HTMLDivElement>(null);
  // Narrow screens scroll the days sideways; start at the newest day once per window, not on every poll.
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth; }, [days.length, projectId]);
  return (
    <section aria-label="Every run" className={`${panel} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-pixel text-[28px] leading-none tracking-[-0.05em]">{s ? `${s.traces.toLocaleString()} runs` : "Runs"}</h2>
          <p className="mt-2 text-[13px] text-[#8B93A1]">{per === 1 ? "Every square is one run." : `Every square is ${per} runs.`} Click a day to open its runs.</p>
        </div>
        <p className="flex gap-4 font-mono text-[11px]">
          <span><span className="text-[#3A424E]">■</span> finished {s ? (s.traces - s.errors).toLocaleString() : ""}</span>
          <span><span className="text-[#FF6B6B]">■</span> failed {s ? s.errors.toLocaleString() : ""}</span>
        </p>
      </div>
      <div ref={scroller} className="mt-5 flex items-end gap-3 overflow-x-auto pb-1 sm:gap-5">
        {days.map((day) => {
          const total = Math.ceil(day.traces / per);
          const bad = Math.min(total, Math.ceil(day.errors / per));
          const href = bucketToRunsHref(projectId, day.day) ?? "#";
          return (
            <Link key={day.day} href={href} className="group flex shrink-0 flex-col items-start gap-2 focus-visible:outline-none" aria-label={`${day.day}: ${day.traces} runs, ${day.errors} failed`}>
              <span className="grid grid-flow-row gap-[2px] p-[2px] group-hover:outline group-hover:outline-1 group-hover:outline-[#F4D44D] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-[#F4D44D]" style={{ gridTemplateColumns: `repeat(${SQUARES_PER_COLUMN_ROW}, 8px)`, transform: "scaleY(-1)" }}>
                {Array.from({ length: total }, (_, i) => (
                  // The column is flipped so squares stack from the bottom; failed ones come last and land on top, where the eye goes first.
                  <span key={i} className={`size-2 ${i >= total - bad ? "bg-[#FF6B6B]" : "bg-[#3A424E]"}`} />
                ))}
              </span>
              <span className="font-mono text-[10px] text-[#6B7380] group-hover:text-[#E6E9EE]">{day.day.slice(5)} · {day.traces}</span>
            </Link>
          );
        })}
        {!days.length ? <p className="py-10 font-mono text-[12px] text-[#8B93A1]">No runs in this window yet.</p> : null}
      </div>
    </section>
  );
}

const arrow = (before: number, after: number, lowerIsBetter: boolean) => {
  if (before === after) return { mark: "•", tone: "text-[#8B93A1]" };
  const up = after > before;
  return { mark: up ? "▲" : "▼", tone: up === lowerIsBetter ? "text-[#FF8A8A]" : "text-[#5BE3A0]" };
};

/** Last 24 hours against the day before: runs, failures, spend and the slowest runs. */
export function SinceYesterday({ bars, now, bucketSeconds }: { bars: HomeBucket[]; now: number; bucketSeconds: number }) {
  const change = lastDayChange(bars, now, bucketSeconds);
  const rows = change ? [
    { text: `Runs ${change.runs[0].toLocaleString()} → ${change.runs[1].toLocaleString()}`, ...arrow(change.runs[0], change.runs[1], false) },
    { text: `Failed ${change.failed[0]} → ${change.failed[1]}`, ...arrow(change.failed[0], change.failed[1], true) },
    { text: `Spend ${formatCost(change.cost[0])} → ${formatCost(change.cost[1])}`, ...arrow(change.cost[0], change.cost[1], true) },
    { text: `Slowest ${formatDuration(change.slowest[0])} → ${formatDuration(change.slowest[1])}`, ...arrow(change.slowest[0], change.slowest[1], true) },
  ] : [];
  return (
    <section aria-label="Since yesterday" className={panel}>
      <h2 className="border-b border-[#1F242C] px-4 py-3 font-pixel text-xl tracking-[-0.04em]">Since yesterday</h2>
      {rows.length ? (
        <ul className="px-4 py-1">
          {rows.map((row) => (
            <li key={row.text} className="flex gap-3 border-b border-[#161A20] py-2.5 text-[13px] last:border-b-0"><span className={`font-mono ${row.tone}`}>{row.mark}</span>{row.text}</li>
          ))}
        </ul>
      ) : <p className="px-4 py-6 font-mono text-[12px] text-[#8B93A1]">Pick 7 days or more to compare with the day before.</p>}
    </section>
  );
}

/** The single biggest error group with its next step. */
export function BiggestProblem({ group, more, now, tracing }: { group: HomeGroup | undefined; more: number; now: number; tracing: TracingLink }) {
  return (
    <section aria-label="Biggest problem" className={`${panel} ${group ? "shadow-[inset_0_3px_0_#FF6B6B]" : ""}`}>
      <div className="flex items-center justify-between border-b border-[#1F242C] px-4 py-3">
        <h2 className="font-pixel text-xl tracking-[-0.04em]">Biggest problem</h2>
        {group ? <span className="font-mono text-[11px] text-[#FF8A8A]">{group.traces} runs</span> : null}
      </div>
      {group ? (
        <div className="p-4">
          <p className="font-mono text-[11px] text-[#8AB4FF]">{group.tool}</p>
          <p className="mt-1.5 break-words text-[14px]">{group.errorType ? `${group.errorType}: ` : ""}{group.message}</p>
          <p className="mt-2 font-mono text-[10.5px] text-[#6B7380]">{group.users ? `${group.users} users hit · ` : ""}last seen {relativeTime(group.lastSeen, now)}</p>
          <div className="mt-4 flex flex-wrap gap-2"><Link href={tracing({ errorGroup: group.id })} className={primary}>Open runs</Link></div>
          {more > 0 ? <Link href={tracing({ status: "error" })} className="mt-4 block font-mono text-[10.5px] text-[#8B93A1] hover:text-[#E6E9EE]">+ {more} smaller error {more === 1 ? "group" : "groups"} →</Link> : null}
        </div>
      ) : <p className="px-4 py-6 font-mono text-[12px] text-[#8B93A1]">Nothing broke in this window.</p>}
    </section>
  );
}

const KIND: Record<TodoItem["kind"], { name: string; tone: string; action: string }> = {
  broke: { name: "Broke", tone: "text-[#FF8A8A]", action: "Open runs" },
  slower: { name: "Slower", tone: "text-[#F4D44D]", action: "See slow runs" },
  quiet: { name: "Quiet", tone: "text-[#F4D44D]", action: "Open runs" },
};

/** Worst-first list of things to look at, each with the button that opens the runs behind it. */
export function TodoList({ groups, bars, bucketSeconds, now, loaded, tracing }: { groups: HomeGroup[]; bars: HomeBucket[]; bucketSeconds: number; now: number; loaded: boolean; tracing: TracingLink }) {
  const items = todoItems(groups, lastDayChange(bars, now, bucketSeconds), formatDuration);
  return (
    <section aria-label="Things to look at" className={panel}>
      <div className="border-b border-[#1F242C] px-5 py-4">
        <h2 className="font-pixel text-[26px] leading-none tracking-[-0.05em]">{items.length ? `${items.length} ${items.length === 1 ? "thing" : "things"} to look at` : "Nothing to look at"}</h2>
        <p className="mt-2 text-[13px] text-[#8B93A1]">{items.length ? "Worst first. Each one opens the runs behind it." : loaded ? "No failures, slowdowns or drops in this window." : "Loading…"}</p>
      </div>
      <ul>
        {items.map((item, i) => (
          <li key={`${item.kind}-${item.title}`} className={`grid gap-3 border-b border-[#161A20] px-5 py-4 last:border-b-0 sm:grid-cols-[80px_1fr_auto] sm:items-center ${i === 0 ? "bg-[#12161B]" : ""}`}>
            <span className={`font-mono text-[10px] uppercase tracking-[0.12em] ${KIND[item.kind].tone}`}>■ {KIND[item.kind].name}</span>
            <span className="min-w-0"><span className="block break-words text-[14px]">{item.title}</span><span className="mt-1 block font-mono text-[10.5px] text-[#6B7380]">{item.detail}</span></span>
            <Link href={tracing(item.filters)} className={i === 0 ? primary : secondary}>{KIND[item.kind].action}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The four numbers stacked for the to-do look's side column. */
export function VitalsColumn({ data }: { data: HomeData | null }) {
  const s = data?.stats;
  const rows = [
    ["Runs", s ? s.traces.toLocaleString() : "…", s?.runningTraces ? `${s.runningTraces} running now` : ""],
    ["Failed", s ? percentText(s.errors, s.traces) : "…", s ? `${s.errors.toLocaleString()} runs` : ""],
    ["Spend", s ? formatCost(s.totalCostUsd) : "…", s && s.traces ? `${formatCost(s.totalCostUsd / s.traces)} per run` : ""],
    ["Slowest 5%", s && s.p95DurationMs ? formatDuration(s.p95DurationMs) : "—", "take longer than this"],
  ];
  return (
    <section aria-label="Numbers" className={panel}>
      {rows.map(([name, value, note], i) => (
        <div key={name} className={`flex items-center justify-between gap-3 px-4 py-3 ${i ? "border-t border-[#1F242C]" : ""}`}>
          <div><p className={label}>{name}</p><p className="mt-1 font-mono text-[10.5px] text-[#6B7380]">{note}</p></div>
          <span className="font-mono text-[20px]">{value}</span>
        </div>
      ))}
    </section>
  );
}
