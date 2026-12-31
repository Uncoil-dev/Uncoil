"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { TraceTimeline, type ViewSpan } from "@/components/dashboard/tracing/trace-views";
import { formatCost, formatDuration } from "@/components/dashboard/tracing/format";
import { buildSpanTree, type SpanTreeNode } from "@/lib/uncoil-ports/treeBuilding";
import { TitleBar } from "./compare-window";
import { totalCost, tokens, usd, type ExampleSpan } from "./run-data";
import type { Case } from "./cases";

// The product's trace view draws in the dashboard's own greys and step colours. Inside this
// page's frame they map onto the page palette: ink grounds, cream lines and text, model calls
// stay yellow, the failed step stays red.
const SKIN = `
.uc-frame [style*="rgb(138, 180, 255)"],.uc-frame [style*="rgb(124, 245, 200)"],.uc-frame [style*="rgb(201, 206, 214)"],.uc-frame [style*="rgb(139, 147, 161)"],.uc-frame [style*="#8AB4FF" i],.uc-frame [style*="#7CF5C8" i],.uc-frame [style*="#C9CED6" i],.uc-frame [style*="#8B93A1" i]{background:#eceae3!important}
.uc-frame [style*="rgb(255, 107, 107)"],.uc-frame [style*="#FF6B6B" i]{background:#ff4d3d!important}
.uc-frame svg[stroke="#8AB4FF"],.uc-frame svg[stroke="#7CF5C8"],.uc-frame svg[stroke="#C9CED6"],.uc-frame svg[stroke="#8B93A1"]{stroke:#eceae3}
.uc-frame svg[stroke="#FF6B6B"]{stroke:#ff4d3d}
.uc-frame .text-\\[\\#FF8A8A\\]{color:#ff4d3d}
.uc-frame .text-\\[\\#C9CED6\\],.uc-frame .text-\\[\\#E6E9EE\\]{color:#eceae3}
.uc-frame .text-\\[\\#8B93A1\\]{color:rgba(236,234,227,.62)}
.uc-frame .text-\\[\\#6B7380\\]{color:rgba(236,234,227,.48)}
.uc-frame .bg-\\[\\#0E1115\\],.uc-frame .bg-\\[\\#111418\\],.uc-frame .bg-\\[\\#0B0D10\\]{background:#090909}
.uc-frame .bg-\\[\\#161B22\\],.uc-frame .bg-\\[\\#12161C\\],.uc-frame .hover\\:bg-\\[\\#12161C\\]:hover,.uc-frame .hover\\:bg-\\[\\#1A1F27\\]:hover,.uc-frame .group:hover .group-hover\\:bg-\\[\\#12161C\\]{background:#1c1b19}
.uc-frame .border-\\[\\#1F242C\\],.uc-frame .border-\\[\\#262C35\\]{border-color:rgba(236,234,227,.16)}
.uc-frame .border-\\[\\#171B21\\]{border-color:rgba(236,234,227,.08)}
.uc-frame .rounded-\\[3px\\],.uc-frame .rounded-md,.uc-frame .rounded{border-radius:0}
@media (max-width:767px){
.uc-frame{--tl-name:112px}
.uc-frame ol[aria-label="Timeline"]>li>button{height:44px}
.uc-frame ol[aria-label="Timeline"]>li>button>span>span{top:12px}
.uc-frame [aria-label="Zoom"] button{min-width:44px;min-height:44px}
.uc-frame .sticky.top-0>span:last-child>span:nth-child(even){display:none}
}
`;

const PHONE = "(max-width: 767px)";
function usePhone() {
  return useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(PHONE);
      m.addEventListener("change", on);
      return () => m.removeEventListener("change", on);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/** Every step's own cost plus everything under it, so a group shows what its children cost. */
function rolledUp(run: readonly ExampleSpan[]) {
  const kids = new Map<string, ExampleSpan[]>();
  for (const s of run) kids.set(s.parentSpanId, [...(kids.get(s.parentSpanId) ?? []), s]);
  const sum = (s: ExampleSpan): number => s.costUsd + (kids.get(s.spanId) ?? []).reduce((n, k) => n + sum(k), 0);
  return { cost: new Map(run.map((s) => [s.spanId, sum(s)])), kids };
}

function useRun(run: readonly ExampleSpan[], folded: ReadonlySet<string>) {
  return useMemo(() => {
    const { roots } = buildSpanTree(run.map((s) => ({ ...s })));
    const { cost, kids } = rolledUp(run);
    const rows: SpanTreeNode[] = [];
    const walk = (n: SpanTreeNode) => {
      rows.push(n);
      if (!folded.has(n.id)) n.children.forEach(walk);
    };
    roots.forEach(walk);
    // The bar label of a group carries the summed cost of its steps, like its row in the tree.
    const spans = new Map<string, ViewSpan>(run.map((s) => [s.spanId, { ...s, costUsd: cost.get(s.spanId) ?? s.costUsd }]));
    const byId = new Map(run.map((s) => [s.spanId, s]));
    return { rows, spans, byId, cost, kids, totalMs: run[0].latencyMs };
  }, [run, folded]);
}

const failed = (s: ViewSpan) => Boolean(s.errorType);

const NO_FOLD: ReadonlySet<string> = new Set();

/**
 * The trace view from the dashboard, drawing one example run and opened on the step that explains
 * it. Click any step to read it. The timeline is as tall as the run's own rows, so a short run
 * leaves no empty space under it.
 */
export function TraceWindow({ c }: { c: Case }) {
  const phone = usePhone();
  // On phones a long group starts folded, so the run fits one screen; it opens from its panel.
  const [open, setOpen] = useState<boolean | null>(null);
  const groupOpen = open ?? !phone;
  const folded = useMemo(() => (c.fold && !groupOpen ? new Set([c.fold]) : NO_FOLD), [c.fold, groupOpen]);
  const run = c.run;
  const { rows, spans, byId, cost, kids, totalMs } = useRun(run, folded);
  const [selected, setSelected] = useState(c.causeSpan);
  const step = byId.get(selected) ?? byId.get(c.causeSpan)!;
  const children = kids.get(step.spanId) ?? [];
  const isGroup = children.length > 0;
  const calls = children.filter((k) => k.modelId).length;
  const hot = step.spanId === c.causeSpan;
  const fields: [string, string, boolean?][] = isGroup
    ? [
        ["Kind", `Group · ${children.length} steps${calls ? ` · ${calls} model calls` : ""}`],
        ["Input", step.detail.input],
        ["Output", step.detail.output],
        ["Cost · latency", `${formatCost(cost.get(step.spanId) ?? 0)} for its steps · ${formatDuration(step.latencyMs)}`, hot],
      ]
    : [
        ["Input", step.detail.input, hot && !step.errorType && c.id === "wrong"],
        ["Output", step.detail.output, (hot && c.id !== "wrong") || Boolean(step.errorType)],
        step.modelId ? ["Model · tokens", `${step.modelId} · ${tokens(step).toLocaleString("en-US")} (${step.inputTokens!.toLocaleString("en-US")} in, ${step.outputTokens!.toLocaleString("en-US")} out)`] : ["Kind", "Tool call · no model, no tokens"],
        ["Cost · latency", `${formatCost(step.costUsd)} · ${formatDuration(step.latencyMs)}`],
      ];
  const bad = run.some((s) => s.errorType);
  // The timeline's toolbar is taller on phones, where its buttons are 44px touch targets.
  const timelineH = (phone ? 53 : 34) + 25 + rows.length * (phone ? 44 : 28) + 6;
  // The step panel beside (or under) the timeline keeps one height for every example run, so
  // switching runs never moves the page; its tallest content is the loop group with its button.

  return (
    <div className="uc-frame border-2 border-[#eceae3] bg-[#090909] text-[#eceae3]">
      <style>{SKIN}</style>
      <TitleBar root="Tracing" crumbs={`${c.agent} › ${c.runId}`} status={`${bad ? "Failed" : "Passed"} · ${usd(totalCost(run))} · ${formatDuration(totalMs)}`} bad={bad} />
      <div className="grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="min-w-0 border-b border-[#eceae3]/15 lg:border-b-0 lg:border-r" style={{ height: timelineH }}>
          <TraceTimeline rows={rows} spans={spans} totalMs={totalMs} selectedId={selected} isFailed={failed} onSelect={setSelected} />
        </div>
        <div className="min-h-[25rem] min-w-0 p-4 md:p-5 lg:min-h-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/55">Selected step</p>
          <p className={`mt-2 font-mono text-base ${step.errorType ? "text-[#ff4d3d]" : ""}`}>{step.name}</p>
          <dl className="mt-4 border-t border-[#eceae3]/25 font-mono text-[11px]">
            {fields.map(([k, v, hot]) => (
              <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 border-b border-[#eceae3]/15 py-2.5">
                <dt className="uppercase tracking-[0.1em] text-[#eceae3]/55">{k}</dt>
                <dd className="min-w-0 break-words">{hot ? <span className="bg-[#f4d44d] px-1 text-black">{v}</span> : v}</dd>
              </div>
            ))}
          </dl>
          {c.fold && (step.spanId === c.fold || !groupOpen) && (
            <button
              type="button"
              onClick={() => {
                setOpen(!groupOpen);
                setSelected(c.fold!);
              }}
              className="mt-4 inline-flex min-h-11 items-center border border-[#eceae3]/40 px-3 font-mono text-[10px] uppercase tracking-[0.14em] hover:border-[#f4d44d] hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d]"
            >
              {groupOpen ? "Fold the loop" : `Unfold its ${kids.get(c.fold)?.length ?? 0} calls`}
            </button>
          )}
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/65">Tap a step on the left · example data</p>
          <span className="sr-only" aria-live="polite">{`${step.name} selected`}</span>
        </div>
      </div>
    </div>
  );
}
