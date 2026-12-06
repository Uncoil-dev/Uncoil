"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Mark, NS_BODY, NS_H2, NsSection } from "./kit";

const CAP = 2;
/** A planner run that keeps re-planning: each step's cost in dollars. The next step would cross the cap. */
const STEPS: readonly { name: string; type: "llm" | "tool"; cost: number }[] = [
  { name: "plan_next", type: "llm", cost: 0.12 },
  { name: "search_docs", type: "tool", cost: 0 },
  { name: "plan_next", type: "llm", cost: 0.19 },
  { name: "search_docs", type: "tool", cost: 0 },
  { name: "plan_next", type: "llm", cost: 0.24 },
  { name: "draft_answer", type: "llm", cost: 0.27 },
  { name: "plan_next", type: "llm", cost: 0.29 },
  { name: "search_docs", type: "tool", cost: 0 },
  { name: "plan_next", type: "llm", cost: 0.31 },
  { name: "draft_answer", type: "llm", cost: 0.13 },
  { name: "plan_next", type: "llm", cost: 0.31 },
];
const NEXT_ESTIMATE = 0.31;
const SPENT = STEPS.reduce((sum, s) => sum + s.cost, 0);
const usd = (n: number) => `$${n.toFixed(2)}`;

const PARTS = [
  { title: "Cost cap", line: "A hard ceiling on dollars, tokens, steps or minutes for one run. The step that would cross it never starts." },
  { title: "Loop stop", line: "Stops a run that repeats the same call with the same result, cycles between steps, or keeps hitting one error." },
  { title: "Kill switch", line: "Stop one run, one agent or the whole project with one call from anywhere. It stays stopped until you clear it." },
];

/** Plays the run once when it scrolls into view; with reduced motion it shows the stopped run straight away. */
function useShown(total: number) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      const done = window.setTimeout(() => setShown(total), 0);
      return () => window.clearTimeout(done);
    }
    const timer = window.setInterval(() => setShown((n) => (n >= total ? n : n + 1)), 260);
    return () => window.clearInterval(timer);
  }, [inView, reduce, total]);
  return { ref, shown };
}

/** The run panel: steps tick in, the spend bar climbs to the yellow cap line, then the next step is refused. */
function RunMeter() {
  const { ref, shown } = useShown(STEPS.length + 1);
  const visible = STEPS.slice(0, Math.min(shown, STEPS.length));
  const spent = visible.reduce((sum, s) => sum + s.cost, 0);
  const stopped = shown > STEPS.length;
  return (
    <div ref={ref} className="min-w-0 border border-[#eceae3]/20 bg-[#111110] font-mono text-[12px]">
      <div className="flex items-center justify-between border-b border-[#eceae3]/15 px-4 py-3 text-[#eceae3]/70">
        <span>planner · run_7f3a</span>
        <span>{stopped ? "stopped by guard" : "running"}</span>
      </div>
      <div className="px-4 pt-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[#eceae3]/70">Spent</span>
          <span className="text-2xl tabular-nums text-[#eceae3]">{usd(spent)}</span>
        </div>
        <div className="relative mt-3 h-3 bg-[#eceae3]/10" role="img" aria-label={`Spent ${usd(spent)} of a ${usd(CAP)} cap`}>
          <div className="h-full bg-[#eceae3] transition-[width] duration-200" style={{ width: `${(spent / CAP) * 100}%` }} />
          <div className="absolute -top-1.5 right-0 h-6 w-[3px] bg-[#f4d44d]" aria-hidden="true" />
        </div>
        <div className="mt-1 flex justify-end text-[11px] text-[#f4d44d]">cap {usd(CAP)}</div>
      </div>
      <ol className="mt-2 max-h-[248px] overflow-hidden px-4 pb-2" aria-label="Steps of the run">
        {visible.map((s, i) => (
          <li key={i} className="flex items-center justify-between border-t border-[#eceae3]/10 py-1.5">
            <span><span className="mr-2 inline-block w-8 text-[#eceae3]/50">{s.type}</span>{s.name}</span>
            <span className="tabular-nums text-[#eceae3]/70">{s.cost ? usd(s.cost) : "—"}</span>
          </li>
        )).slice(-8)}
      </ol>
      <div className={`border-t-2 border-[#f4d44d] bg-[#f4d44d] px-4 py-3 text-[#090909] transition-opacity duration-300 ${stopped ? "opacity-100" : "opacity-0"}`} aria-hidden={!stopped}>
        <p className="font-semibold">Step 12 never started.</p>
        <p className="mt-1">cost_cap · max_cost_usd · {usd(SPENT)} spent + {usd(NEXT_ESTIMATE)} next call &gt; {usd(CAP)}</p>
      </div>
    </div>
  );
}

/** Trial section: the Spend Guard, the one thing that acts before the bill instead of after it. */
export function GuardSection() {
  return (
    <NsSection id="ns-guard" kicker="Spend Guard">
      <div className="mt-6 grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-16">
        <div className="min-w-0">
          <h2 id="ns-guard-title" className={NS_H2}>
            Stop a runaway agent <Mark>before the bill does.</Mark>
          </h2>
          <p className={`mt-6 max-w-[34rem] ${NS_BODY}`}>
            Alerts tell you after the money is gone. The Spend Guard checks every step inside your own code, so a run that
            loops or overspends is stopped on the spot. No proxy in the middle, and the model never gets a vote.
          </p>
          <ul className="mt-8 grid gap-px bg-[#eceae3]/15 sm:grid-cols-3">
            {PARTS.map((p) => (
              <li key={p.title} className="bg-[#090909] p-4 sm:pr-5">
                <p className="font-sans text-base font-semibold">{p.title}</p>
                <p className="mt-2 font-sans text-[15px] leading-6 text-[#eceae3]/80">{p.line}</p>
              </li>
            ))}
          </ul>
          <pre className="mt-8 overflow-x-auto border border-[#eceae3]/15 bg-[#111110] p-4 font-mono text-[13px] leading-6 text-[#eceae3]/90">
            <code>{`traceAgent(runPlanner, {
  guard: { maxCostUsd: 2, loop: { maxRepeats: 3 } },
})`}</code>
          </pre>
          <p className="mt-4 font-sans text-[15px] text-[#eceae3]/75">
            Cost caps and loop stops are in the SDK on every plan, Free included.
          </p>
          <Link href="/docs/spend-guard" className="mt-6 inline-flex min-h-11 items-center gap-2 font-sans text-base font-medium underline underline-offset-4 hover:text-[#f4d44d]">
            How the Spend Guard works <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <RunMeter />
      </div>
    </NsSection>
  );
}
