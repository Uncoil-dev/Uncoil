"use client";

import { useState } from "react";
import { plans } from "@/lib/pricing-plans";
import { LABEL } from "@/components/marketing/home/ui";
import { RUN_STEPS, SpanWalk } from "./span-walk";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const runsOn = (planIndex: number, perRun: number) => Math.floor(plans[planIndex].spanLimit / perRun);

// ── Pick your agent ────────────────────────────────────────────────────────────────────────

/** Three example runs of different sizes; the step lists are illustrations, not measurements. */
const AGENTS = [
  { name: "Chatbot", steps: ["Agent", "Model"], line: "A plain chatbot: the run and one model call. Two spans." },
  { name: "Support agent", steps: [...RUN_STEPS], line: "Looks up the order, searches the docs, answers. Nine spans." },
  { name: "Research agent", steps: ["Agent", "Model", "Search", "Search", "Search", "Model", "Fetch", "Fetch", "Fetch", "Fetch", "Model", "Tool", "Model", "Model"], line: "Searches, reads pages, writes it up. Fourteen spans." },
] as const;

export function AgentPicker() {
  const [at, setAt] = useState(1);
  const a = AGENTS[at];
  const per = a.steps.length;
  return (
    <div>
      <div role="tablist" aria-label="Pick an agent" className={`flex w-fit flex-wrap border-l-2 border-t-2 border-[#eceae3] ${LABEL}`}>
        {AGENTS.map((g, i) => (
          <button key={g.name} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)} className={`min-h-12 border-b-2 border-r-2 border-[#eceae3] px-5 transition-colors ${i === at ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"}`}>
            {g.name}
          </button>
        ))}
      </div>
      <div className="mt-10"><SpanWalk key={a.name} steps={a.steps} line={a.line} /></div>
      <div className="mt-8 grid border-l-2 border-t-2 border-[#eceae3] sm:grid-cols-3">
        {[0, 1, 2].map((p) => (
          <div key={p} className={`border-b-2 border-r-2 border-[#eceae3] p-5 ${p === 0 ? "bg-[#eceae3] text-[#090909]" : ""}`}>
            <p className={`opacity-70 ${LABEL}`}>{plans[p].name} · {plans[p].spans} spans</p>
            <p className="mt-3 font-pixel text-[2.25rem] leading-none tracking-[-0.06em]">{fmt(runsOn(p, per))} <span className="text-[0.5em]">runs a month</span></p>
          </div>
        ))}
      </div>
    </div>
  );
}
