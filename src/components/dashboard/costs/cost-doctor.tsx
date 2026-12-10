"use client";

import { useEffect, useState } from "react";
import { formatCostUsd } from "@/lib/cost-breakdown";
import { totalSaved, type CostFix, type CostFixRule } from "@/lib/cost-doctor";

const RULE_LABELS: Record<CostFixRule, string> = {
  "model-size": "Model too big",
  duplicates: "Repeated calls",
  retries: "Runaway retries",
  "prompt-size": "Huge prompts",
};

/** Ranked fixes for the last seven days. Rules over stored token counts and prices; no model is called. */
export function CostDoctorView({ fixes, onPickModel }: { fixes: CostFix[]; onPickModel?: (model: string) => void }) {
  const saved = totalSaved(fixes);
  return (
    <section aria-label="Cost doctor" className="border-b border-[#1F242C] px-5 py-4">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">Cost doctor</h2>
        <span className="font-mono text-[11px] text-[#8B93A1]">Last 7 days, ranked by what each fix would save</span>
        {fixes.length ? <span className="ml-auto font-mono text-xs text-[#8B93A1]">Up to <span className="text-[#F4D44D]" data-testid="doctor-total">{formatCostUsd(saved)}</span> a week</span> : null}
      </div>
      {fixes.length === 0 ? (
        <p className="mt-3 text-xs text-[#8B93A1]">Nothing worth fixing this week. No short calls on oversized models, repeated prompts, runaway retries or huge prompts crossed the thresholds.</p>
      ) : (
        <ol className="mt-3 grid gap-px border border-[#1F242C] bg-[#1F242C]">
          {fixes.map((fix, index) => (
            <li key={fix.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 bg-[#0E1115] p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
              <span className="font-mono text-xs text-[#6B7380]">{index + 1}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="border border-[#262C35] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#8B93A1]">{RULE_LABELS[fix.rule]}</span>
                  <span className="text-[13px] font-medium text-[#E6E9EE]">{fix.title}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#8B93A1]">{fix.detail}</p>
                {onPickModel ? <button type="button" onClick={() => onPickModel(fix.model)} className="mt-1.5 text-xs text-[#8AB4FF] hover:underline">See {fix.model} spend</button> : null}
              </div>
              <div className="col-start-2 font-mono sm:col-start-3 sm:text-right">
                <div className="text-lg font-medium text-[#F4D44D]">{formatCostUsd(fix.savedUsd)}</div>
                <div className="text-[10px] uppercase tracking-wider text-[#6B7380]">saved a week</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function CostDoctor({ projectId, onPickModel }: { projectId: string; onPickModel?: (model: string) => void }) {
  const [fixes, setFixes] = useState<CostFix[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}/cost-doctor`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => (response.ok ? ((await response.json()) as { fixes: CostFix[] }).fixes : null))
      .then((list) => { if (!controller.signal.aborted) setFixes(list); })
      .catch(() => { if (!controller.signal.aborted) setFixes(null); });
    return () => controller.abort();
  }, [projectId]);
  // A failed or slow request shows nothing instead of an error; the rest of the page does not depend on it.
  return fixes ? <CostDoctorView fixes={fixes} onPickModel={onPickModel} /> : null;
}
