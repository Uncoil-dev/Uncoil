"use client";

import { compactNumber, formatCost, formatDuration } from "@/components/dashboard/tracing/format";
import { isFailed as diffFailed, stepName, stepType, totals, type AlignedRow, type DiffSpan } from "@/lib/trace-diff";
import { compare } from "./compare";
import { totalCost, usd } from "./run-data";
import type { Case } from "./cases";

// Kept apart from product-view.tsx: that file draws the dashboard's timeline, which brings the
// whole graph library with it, and the homepage only shows this window.

export function TitleBar({ root, crumbs, status, bad }: { root: string; crumbs: string; status: string; bad?: boolean }) {
  return (
    <div className="flex flex-col items-start gap-1.5 border-b border-[#eceae3]/15 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/60 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <span className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
        <span aria-hidden="true" className="flex gap-1">
          <span className="size-2 bg-[#eceae3]/30" />
          <span className="size-2 bg-[#eceae3]/30" />
          <span className="size-2 bg-[#eceae3]/30" />
        </span>
        <span className="truncate">
          <span className="hidden sm:inline">{root} › </span>
          {crumbs}
        </span>
      </span>
      <span className={`flex shrink-0 items-center gap-2 ${bad ? "text-[#eceae3]" : "text-[#f4d44d]"}`}>
        <span className={`size-2 ${bad ? "bg-[#ff4d3d]" : "bg-[#f4d44d]"}`} aria-hidden="true" />
        {status}
      </span>
    </div>
  );
}

const TOTALS: { label: string; pick: (t: ReturnType<typeof totals>) => number; show: (n: number) => string }[] = [
  { label: "Latency", pick: (t) => t.durationMs, show: formatDuration },
  { label: "Cost", pick: (t) => t.costUsd, show: formatCost },
  { label: "Tokens", pick: (t) => t.tokens, show: compactNumber },
  { label: "Model calls", pick: (t) => t.llm, show: String },
  { label: "Errors", pick: (t) => t.errors, show: String },
];

function Cell({ span }: { span?: DiffSpan }) {
  if (!span) return <div className="px-3 py-1.5 text-[11px] text-[#eceae3]/35">— not in this run</div>;
  const bad = diffFailed(span);
  return (
    <div className="min-w-0 px-3 py-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="bg-[#eceae3]/10 px-1.5 font-mono text-[10px] uppercase text-[#eceae3]/65">{stepType(span)}</span>
        <span className={`min-w-0 truncate ${bad ? "text-[#ff4d3d]" : ""}`}>{stepName(span)}</span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-[#eceae3]/60">
          {formatDuration(span.latencyMs)}
          {span.costUsd ? ` · ${formatCost(span.costUsd)}` : ""}
        </span>
      </div>
      {bad ? <div className="truncate font-mono text-[11px] text-[#ff4d3d]">{span.errorType} · {span.errorMessage}</div> : null}
    </div>
  );
}

function StepRow({ row }: { row: AlignedRow }) {
  const changed = row.kind !== "same";
  return (
    <li className={`grid grid-cols-2 border-b border-[#eceae3]/8 text-[12px] last:border-b-0 [&>*:first-child]:border-r [&>*:first-child]:border-[#eceae3]/10 ${changed ? "bg-[#eceae3]/[0.04] shadow-[inset_3px_0_0_#f4d44d]" : ""}`}>
      <Cell span={row.a} />
      <Cell span={row.b} />
    </li>
  );
}

/**
 * The Compare view's "Two runs" mode, as the dashboard lays it out: the totals of both runs, then
 * every step lined up side by side with the rows that differ marked. Computed with the product's
 * own comparison code from the two example runs.
 */
export function CompareWindow({ c, rows: room }: { c: Case; rows: number }) {
  const { ta, tb, rows, differ } = compare(c);
  return (
    <div className="uc-frame border-2 border-[#eceae3] bg-[#090909] text-[#eceae3]">
      <TitleBar root="Compare" crumbs="two runs" status={`Run B passed · ${usd(totalCost(c.fix.after))}`} />
      <div className="grid grid-cols-2 gap-3 border-b border-[#eceae3]/15 px-3 py-2.5 font-mono text-[10px] uppercase tracking-[0.12em]">
        <span className="min-w-0 sm:truncate"><span className="bg-[#f4d44d] px-1.5 text-black">Run A</span> {c.runId} · failed</span>
        <span className="min-w-0 sm:truncate"><span className="bg-[#eceae3] px-1.5 text-black">Run B</span> {c.fix.afterId} · after the fix</span>
      </div>
      <dl aria-label="Totals" className="grid grid-cols-2 gap-px border-b border-[#eceae3]/15 bg-[#eceae3]/15 sm:grid-cols-5">
        {TOTALS.map(({ label, pick, show }) => {
          const va = pick(ta);
          const vb = pick(tb);
          const drop = va === 0 ? 0 : Math.round(((va - vb) / va) * 100);
          return (
            <div key={label} className="bg-[#090909] px-3 py-2.5 last:col-span-2 sm:last:col-span-1">
              <dt className="text-[11px] text-[#eceae3]/60">{label}</dt>
              <dd className="font-mono text-[13px] tabular-nums">
                {show(va)} <span className="text-[#eceae3]/65">vs</span> {show(vb)}
              </dd>
              <dd className={`font-mono text-[11px] ${drop > 0 ? "text-[#f4d44d]" : "text-[#eceae3]/65"}`}>{drop > 0 ? `−${drop}%` : "same"}</dd>
            </div>
          );
        })}
      </dl>
      <div className="flex items-center gap-3 border-b border-[#eceae3]/15 px-3 py-2">
        <p className="text-xs font-medium">Steps side by side</p>
        <p className="font-mono text-[11px] text-[#eceae3]/60">
          {differ} of {rows.length} differ
        </p>
      </div>
      {/* A fixed window onto the steps, so switching cases never moves the page; long runs scroll inside it. */}
      <ul aria-label="Steps side by side" tabIndex={0} className="overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]" style={{ height: room * 30 }}>
        {rows.map((row, i) => (
          <StepRow key={i} row={row} />
        ))}
      </ul>
    </div>
  );
}
