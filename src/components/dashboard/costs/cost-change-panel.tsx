"use client";

import { useEffect, useState } from "react";
import { formatCostUsd } from "@/lib/cost-breakdown";
import { parseChangeWindow } from "@/lib/cost-change-window";
import type { ChangeReport, ContextGrowth } from "@/lib/cost-change";

export type CostChangeResponse = { report: ChangeReport; context: ContextGrowth | null };
const tokens = (value: number) => Math.round(value).toLocaleString("en");

const points = (value: number | null | undefined): string | null => typeof value === "number" && Number.isFinite(value) ? `${value >= 0 ? "+" : "-"}${Math.round(Math.abs(value) * 100)}%` : null;

/** Renders one comparison. Says nothing when nothing changed or there is too little data to compare. */
export function CostChangeView({ report, context = null }: { report: ChangeReport | null; context?: ContextGrowth | null }) {
  const changed = report?.status === "changed" && report.findings.length > 0 ? report : null;
  const costPercent = points(changed?.costPerRunChange);
  const latencyPercent = points(changed?.latencyChange);
  if (!changed && !context) return null;
  return (
    <section aria-label="What changed" className="border-b border-[#1F242C] px-5 py-4" data-testid="cost-change">
      <h2 className="text-sm font-semibold">What changed since the period before</h2>
      {changed ? (
        <p className="mt-1 font-mono text-xs text-[#8B93A1]">
          Cost per run {formatCostUsd(changed.costPerRunBefore)} to {formatCostUsd(changed.costPerRunAfter)}{costPercent ? ` (${costPercent})` : ""}{latencyPercent ? `, successful-run p95 time ${latencyPercent}` : ""}.
        </p>
      ) : null}
      <ul className="mt-3 grid gap-px border border-[#1F242C] bg-[#1F242C]">
        {context ? (
          <li className="bg-[#0E1115] px-3 py-2.5" data-testid="context-growth">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-sm text-[#E6E9EE]">Input tokens per call grow with the session turn</span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#8B93A1]">suspected</span>
            </div>
            <p className="mt-1 text-xs text-[#8B93A1]">About {tokens(context.firstInput)} tokens at turn {context.firstTurn} and {tokens(context.lastInput)} at turn {context.lastTurn} ({context.ratio.toFixed(1)}x), in a near-straight line. That is what resending the whole history on every turn looks like. Whether the model or prompt changed is not part of this check.</p>
          </li>
        ) : null}
        {(changed?.findings ?? []).map((finding, index) => (
          <li key={`${finding.kind}-${index}`} className="bg-[#0E1115] px-3 py-2.5">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-sm text-[#E6E9EE]">{finding.title.replaceAll("`", "")}</span>
              <span className={`font-mono text-[10px] uppercase tracking-wider ${finding.confidence === "measured" ? "text-[#F4D44D]" : "text-[#8B93A1]"}`}>{finding.confidence}</span>
              {finding.usdPerRun !== null ? <span className="font-mono text-xs text-[#E6E9EE]">{finding.usdPerRun >= 0 ? "+" : "-"}{formatCostUsd(Math.abs(finding.usdPerRun))} per run</span> : null}
            </div>
            <p className="mt-1 text-xs text-[#8B93A1]">{finding.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Fetches the comparison for the window the Costs page is showing. Failures stay silent: the page works without it. */
export function CostChangePanel({ projectId, from, to }: { projectId: string; from: number; to: number }) {
  if (!parseChangeWindow(String(from), String(to))) {
    return <p className="px-5 py-3 text-xs text-[#8B93A1]">Choose a range of 1 hour to 31 days to compare cost changes.</p>;
  }
  return <Comparison key={[projectId, from, to].join(":")} projectId={projectId} from={from} to={to} />;
}

function Comparison({ projectId, from, to }: { projectId: string; from: number; to: number }) {
  const [data, setData] = useState<CostChangeResponse | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}/cost-change?from=${from}&to=${to}`, { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (!controller.signal.aborted) setData(body as CostChangeResponse | null); })
      .catch(() => {});
    return () => controller.abort();
  }, [projectId, from, to]);
  return <CostChangeView report={data?.report ?? null} context={data?.context ?? null} />;
}
