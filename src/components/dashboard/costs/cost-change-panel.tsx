"use client";

import { useEffect, useState } from "react";
import { formatCostUsd } from "@/lib/cost-breakdown";
import type { ChangeReport } from "@/lib/cost-change";

const points = (value: number) => `${value >= 0 ? "+" : "-"}${Math.round(Math.abs(value) * 100)}%`;

/** Renders one comparison. Says nothing when nothing changed or there is too little data to compare. */
export function CostChangeView({ report }: { report: ChangeReport | null }) {
  if (!report || report.status !== "changed") return null;
  return (
    <section aria-label="What changed" className="border-b border-[#1F242C] px-5 py-4" data-testid="cost-change">
      <h2 className="text-sm font-semibold">What changed since the period before</h2>
      <p className="mt-1 font-mono text-xs text-[#8B93A1]">
        Cost per run {formatCostUsd(report.costPerRunBefore)} to {formatCostUsd(report.costPerRunAfter)} ({points(report.costPerRunChange)}), successful-run p95 time {points(report.latencyChange)}.
      </p>
      <ul className="mt-3 grid gap-px border border-[#1F242C] bg-[#1F242C]">
        {report.findings.map((finding, index) => (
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
  const [report, setReport] = useState<ChangeReport | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}/cost-change?from=${from}&to=${to}`, { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (!controller.signal.aborted) setReport(body as ChangeReport | null); })
      .catch(() => {});
    return () => controller.abort();
  }, [projectId, from, to]);
  return <CostChangeView report={report} />;
}
