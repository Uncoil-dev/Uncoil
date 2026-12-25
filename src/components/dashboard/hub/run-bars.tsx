import Link from "next/link";
import { slotLabel, count } from "./overview-format";
import type { OverviewRange } from "@/lib/projects-overview";

/** One bar per slot, taller when busier, with the failed runs in red at the bottom. An empty slot keeps a thin line. */
export function RunBars({ range, slots, runs, failed, now, projectId, large = false }: {
  range: OverviewRange; slots: number[]; runs: number[]; failed: number[]; now: number;
  /** Bars of one project open that time in its Tracing; the chart of all projects has nowhere to go. */
  projectId?: string;
  large?: boolean;
}) {
  const busiest = Math.max(1, ...runs);
  return (
    <ol className={`flex items-end ${large ? "h-[108px] gap-1 max-sm:h-[92px] max-sm:gap-[3px]" : "h-8 gap-0.5"}`} aria-label={`Runs over time, ${count(runs.reduce((sum, n) => sum + n, 0))} in total`}>
      {slots.map((start, i) => {
        const label = `${slotLabel(range, start)}, ${count(runs[i])} run${runs[i] === 1 ? "" : "s"}${failed[i] ? `, ${count(failed[i])} failed` : ""}`;
        const bar = (
          <span className="flex w-full flex-col justify-end gap-px" style={{ height: `${(100 * runs[i]) / busiest}%`, minHeight: failed[i] ? 5 : 2 }}>
            {runs[i] > failed[i] ? <span className={`min-h-0 flex-1 ${large ? "bg-[#8B95A3]" : "bg-[#5B6472]"}`} /> : null}
            {failed[i] ? <span className="min-h-1 shrink-0 bg-[#FF6B6B]" style={{ height: `${(100 * failed[i]) / runs[i]}%` }} /> : null}
          </span>
        );
        return (
          <li key={start} className="flex h-full min-w-0 flex-1 items-end" title={label}>
            {!runs[i] ? <span className="h-px w-full bg-[#2B323C]"><span className="sr-only">{label}</span></span>
              : projectId ? <Link aria-label={label} href={`/dashboard/${projectId}/tracing?from=${start}&to=${(slots[i + 1] ?? now) - 1}&environment=all`} className="flex h-full w-full items-end hover:opacity-70 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#E6E9EE]">{bar}</Link>
              : <>{bar}<span className="sr-only">{label}</span></>}
          </li>
        );
      })}
    </ol>
  );
}
