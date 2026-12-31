"use client";

import { Download } from "lucide-react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { SettingsBlock, settingsButton } from "@/components/dashboard/settings/settings-ui";
import { downloadFile } from "@/components/dashboard/tracing/format";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { useRefreshedQuery } from "@/hooks/use-refreshed-query";
import { usageCsv, type DayUsage } from "@/lib/usage-days";

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Spans saved per day this month, with a CSV download of the same numbers. */
export function DailyUsageChart({ projectId }: { projectId: string }) {
  const { isAuthenticated } = useConvexAuthReadiness();
  // Days of a month over many runs: new data alone does not reload it, every ten minutes is enough.
  const { data: usage } = useRefreshedQuery(
    api.billing.getDailyUsage,
    isAuthenticated ? { projectId: projectId as Id<"projects"> } : "skip",
    [],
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
    <SettingsBlock
      title="Spans per day"
      text="This month (UTC), across every project on your plan."
      action={
        <button
          type="button"
          onClick={() => downloadFile(`uncoil-usage-${last?.day.slice(0, 7) ?? "month"}.csv`, usageCsv(days), "text/csv;charset=utf-8")}
          className={settingsButton}
        >
          <Download className="size-3.5" /> Download CSV
        </button>
      }
    >
      <div className="p-4">
      {total === 0 ? (
        <>
          <div aria-hidden className="flex h-24 items-end gap-px border-b border-[#262C35] sm:gap-0.5">{days.map((d) => <span key={d.day} className="h-[3px] min-w-0 flex-1 bg-[#1A1F27]" />)}</div>
          <p className="mt-2 text-[12px] text-[#8B93A1]">No spans saved yet this month. Each day gets a bar once your agent sends something.</p>
        </>
      ) : (
        <>
          <div className="flex h-32 items-end gap-px sm:gap-0.5" role="img" aria-label={`${total.toLocaleString()} spans over ${days.length} days`}>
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
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[#8B93A1]">
            <span>{first ? dayLabel(first.day) : ""}</span>
            <span>Peak {max.toLocaleString()} / day</span>
            <span>{last ? dayLabel(last.day) : ""}</span>
          </div>
          {truncated ? <p className="mt-3 text-[12px] text-[#8B93A1]">Very large months are counted approximately.</p> : null}
        </>
      )}
    </div>
    </SettingsBlock>
  );
}
