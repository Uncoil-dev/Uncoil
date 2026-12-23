import Link from "next/link";
import { compactNumber, formatCost, fullTimestamp, relativeTime } from "@/components/dashboard/tracing/format";
import type { FailureRun } from "@/lib/tinybird";

/** The newest runs behind one failure type: when, which customer, why, and links that open the run and the customer. */
export function FailureRuns({ projectId, name, total, runs, now }: { projectId: string; name: string; total: number; runs: FailureRun[]; now: number }) {
  if (!runs.length) return null;
  const base = `/dashboard/${encodeURIComponent(projectId)}`;
  return (
    <div className="mt-4">
      <h3 className="mb-1 text-xs text-[#C9CED6]">{total > runs.length ? `Newest ${runs.length} of ${compactNumber(total)} runs` : "Runs"}</h3>
      <div role="region" tabIndex={0} aria-label={`Runs: ${name}`} className="max-h-80 overflow-auto border border-[#1F242C]">
        <table className="w-full min-w-[520px] border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-[#111418] text-[11px] text-[#6B7380]">
            <tr>{["Started", "User", "Why", "Cost"].map((label) => <th key={label} scope="col" className={`px-2.5 py-1.5 font-normal ${label === "Cost" ? "text-right" : ""}`}>{label}</th>)}</tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.runId} className="border-t border-[#1F242C] align-top hover:bg-[#14181D]">
                <td className="whitespace-nowrap px-2.5 py-1.5 font-mono" title={fullTimestamp(run.startedAt)}>
                  <Link href={`${base}/tracing?${new URLSearchParams({ trace: run.runId, ...(run.stepId ? { step: run.stepId } : {}), range: "90d", environment: "all" })}`}
                    aria-label={`Open the run started ${relativeTime(run.startedAt, now)}${run.endUserId ? ` by ${run.endUserId}` : ""}`} className="text-[#8AB4FF] underline underline-offset-2">{relativeTime(run.startedAt, now)}</Link>
                </td>
                <td className="max-w-40 truncate px-2.5 py-1.5 font-mono" title={run.endUserId || undefined}>
                  {run.endUserId ? <Link href={`${base}/users?${new URLSearchParams({ id: run.endUserId, range: "90d" })}`} className="text-[#8AB4FF] underline underline-offset-2">{run.endUserId}</Link> : <span className="text-[#6B7380]">not sent</span>}
                </td>
                <td className="max-w-80 break-words px-2.5 py-1.5 text-[#C9CED6]">{run.evidence}{run.status === "recovered" ? <span className="text-[#8B93A1]"> (recovered)</span> : null}</td>
                <td className="px-2.5 py-1.5 text-right font-mono">{formatCost(run.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
