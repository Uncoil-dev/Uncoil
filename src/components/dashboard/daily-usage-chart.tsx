"use client";

import { Download } from "lucide-react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { Panel } from "@/components/dashboard/project-admin-shell";
import { downloadFile } from "@/components/dashboard/tracing/format";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { useRefreshedQuery } from "@/hooks/use-refreshed-query";
import { usageCsv, type DayUsage } from "@/lib/usage-days";

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Spans saved per day this month, with a CSV download of the same numbers. */
export function DailyUsageChart({ projectId }: { projectId: string }) {
  const { isAuthenticated } = useConvexAuthReadiness();
  const { data: usage } = useRefreshedQuery(
    api.billing.getDailyUsage,
    isAuthenticated ? { projectId: projectId as Id<"projects"> } : "skip",
    [projectId],
  );
  if (!usage) return <div className="h-64 w-full animate-pulse border border-[#262C35] bg-[#0E1115]" />;
  return <DailyUsageChartView days={usage.days} truncated={usage.truncated} />;
}

export function DailyUsageChartView({ days, truncated }: { days: DayUsage[]; truncated?: boolean }) {
  const max = Math.max(1, ...days.map((d) => d.spans));
  const total = days.reduce((sum, d) => sum + d.spans, 0);
  const first = days[0];
  const last = days[days.length - 1];

  return (
    <Panel
      title="Spans per day"
      hint="Spans saved each day this month (UTC), across every project on your plan. The same numbers download as a spreadsheet."
      action={
        <button
          type="button"
          onClick={() => downloadFile(`uncoil-usage-${last?.day.slice(0, 7) ?? "month"}.csv`, usageCsv(days), "text/csv;charset=utf-8")}
          className="inline-flex h-8 items-center gap-2 border border-[#262C35] px-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[#E6E9EE] hover:border-[#F4D44D]"
        >
          <Download className="size-3.5" /> Download CSV
        </button>
      }
    >
      {total === 0 ? (
        <p className="font-mono text-[11px] uppercase text-[#8B93A1]">No spans saved yet this month.</p>
      ) : (
        <>
          <div className="flex h-40 items-end gap-px sm:gap-0.5" role="img" aria-label={`${total.toLocaleString()} spans over ${days.length} days`}>
            {days.map((d) => (
              <div
                key={d.day}
                title={`${dayLabel(d.day)}: ${d.spans.toLocaleString()} spans in ${d.runs.toLocaleString()} runs`}
                className="flex h-full min-w-0 flex-1 items-end"
              >
                <div className="w-full bg-[#F4D44D]" style={{ height: `${d.spans === 0 ? 0 : Math.max(2, (d.spans / max) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between font-mono text-[10px] uppercase tracking-widest text-[#8B93A1]">
            <span>{first ? dayLabel(first.day) : ""}</span>
            <span>Peak {max.toLocaleString()} / day</span>
            <span>{last ? dayLabel(last.day) : ""}</span>
          </div>
          {truncated ? <p className="mt-3 font-mono text-[11px] text-[#8B93A1]">Very large months are counted approximately.</p> : null}
        </>
      )}
    </Panel>
  );
}
