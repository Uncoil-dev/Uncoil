"use client";

import { useState } from "react";
import { FAIL, Window } from "./kit";

type Step = { name: string; kind: "run" | "llm" | "tool"; depth: number; start: number; len: number; ms: string; failed?: boolean };

/** One example run: a support agent whose knowledge-index call resets and is retried. Offsets and lengths are percentages of the run. */
const STEPS: readonly Step[] = [
  { name: "support_agent", kind: "run", depth: 0, start: 0, len: 100, ms: "4.82 s" },
  { name: "classify_intent", kind: "llm", depth: 1, start: 1, len: 11, ms: "0.52 s" },
  { name: "search_kb", kind: "tool", depth: 1, start: 13, len: 44, ms: "2.10 s", failed: true },
  { name: "plan_next", kind: "llm", depth: 1, start: 58, len: 14, ms: "0.66 s" },
  { name: "search_kb", kind: "tool", depth: 1, start: 73, len: 6, ms: "0.28 s", failed: true },
  { name: "draft_answer", kind: "llm", depth: 1, start: 80, len: 19, ms: "0.92 s" },
];

/** The trace waterfall: every step of a run as a bar on one time axis, the failed step marked in red. */
/** `ok` shows the run as it looked while it ran, before anyone knew a step had failed. */
export function TraceMock({ compact = false, ok = false }: { compact?: boolean; ok?: boolean }) {
  const [pick, setPick] = useState(2);
  const s = STEPS[pick];
  const bad = (st: Step) => !!st.failed && !ok;
  return (
    <Window title="Run support_agent · run_8f21" meta={ok ? "4.82 s · $0.031" : "4.82 s · $0.031 · 2 errors"}>
      <div aria-label="Steps of the run" className="px-4 py-3 font-mono text-[12px]">
        {STEPS.map((st, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setPick(i)}
            aria-pressed={pick === i}
            className={`grid w-full grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_3.5rem] items-center gap-3 py-[7px] text-left focus-visible:outline-2 focus-visible:outline-[#f4d44d] ${pick === i ? "bg-[#eceae3]/10" : "hover:bg-[#eceae3]/5"}`}
          >
            <span className="truncate" style={{ paddingLeft: st.depth * 14 }}>
              <span className="mr-2 inline-block w-7 text-[#eceae3]/45">{st.kind}</span>
              <span style={bad(st) ? { color: FAIL } : undefined}>{st.name}</span>
            </span>
            <span className="relative h-3 bg-[#eceae3]/8" aria-hidden="true">
              <span className="absolute inset-y-0" style={{ left: `${st.start}%`, width: `${st.len}%`, background: bad(st) ? FAIL : st.kind === "run" ? "#eceae3" : "#eceae3aa" }} />
            </span>
            <span className="text-right tabular-nums text-[#eceae3]/70">{st.ms}</span>
          </button>
        ))}
      </div>
      {!compact && (
        <div className="border-t border-[#eceae3]/15 px-4 py-3 font-mono text-[12px] leading-5" aria-live="polite">
          <p className="text-[#eceae3]/55">{s.name} · {s.kind} · {s.ms}</p>
          {bad(s) ? (
            <p className="mt-1" style={{ color: FAIL }}>ConnectionError: connection reset by peer (request 8f21a0c4)</p>
          ) : (
            <p className="mt-1 text-[#eceae3]/80">{s.kind === "llm" ? "gpt-4.1-mini · 412 in / 96 out tokens" : "ok"}</p>
          )}
        </div>
      )}
    </Window>
  );
}

const TABS = ["Overview", "Evidence", "Proposed fix"] as const;

/** The cause card for one failure group: what happened, the runs that prove it and the fix, with the hand-off to a coding agent. */
export function IssueMock() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  return (
    <Window title="Error group · search_kb" meta="486 runs · since v1.12.3">
      <div className="p-4 md:p-5">
        <p className="font-sans text-lg font-semibold leading-6 text-[#eceae3]">search_kb cannot reach the knowledge index</p>
        <div role="tablist" aria-label="Cause card" className="mt-4 flex gap-1 border-b border-[#eceae3]/15">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-3 py-2 font-sans text-sm focus-visible:outline-2 focus-visible:outline-[#f4d44d] ${tab === t ? "border-[#f4d44d] text-[#eceae3]" : "border-transparent text-[#eceae3]/60 hover:text-[#eceae3]"}`}
            >
              {t}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="min-h-[10.5rem] pt-4 font-sans text-[15px] leading-6 text-[#eceae3]/90">
          {tab === "Overview" && (
            <p>The index client opens a new connection for every call. The pool drops idle connections after 30 s, so the first call after a quiet minute is reset. The agent retries once, hits the same wall and gives up with a wrong answer.</p>
          )}
          {tab === "Evidence" && (
            <ul className="space-y-2 font-mono text-[12px] text-[#eceae3]/75">
              {["run_8f21 · step 3 · reset after 2.10 s", "run_c36b · step 3 · reset after 2.04 s", "run_a901 · step 5 · reset after 2.31 s"].map((r) => (
                <li key={r} className="border-l-2 border-[#eceae3]/30 pl-3">{r}</li>
              ))}
              <li className="font-sans text-[13px] text-[#eceae3]/60">All 486 are the same step, the same error and the same first call after idle.</li>
            </ul>
          )}
          {tab === "Proposed fix" && (
            <div>
              <p className="border-l-[3px] border-[#f4d44d] pl-4">Reuse one client for the whole process and retry once on a reset before the step fails.</p>
              <p className="mt-4 font-mono text-[11px] text-[#eceae3]/55">Copy it as a prompt for your coding agent</p>
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-2 font-sans text-[13px]">
          <span className="border border-[#eceae3]/30 px-3 py-1.5">Copy for coding agent</span>
          <span className="border border-[#eceae3]/30 px-3 py-1.5">Mark as fixed</span>
        </div>
      </div>
    </Window>
  );
}

/** Spend per day split by model: a stacked bar chart drawn as plain boxes, with the cap as a yellow line. */
const DAYS = [
  [3.1, 1.2], [3.4, 1.1], [2.9, 1.4], [3.8, 1.3], [4.1, 1.9], [2.2, 0.9], [2.0, 0.8],
  [3.6, 1.5], [3.9, 1.6], [4.4, 2.1], [4.2, 1.8], [9.4, 3.1], [3.7, 1.4], [3.3, 1.2],
] as const;
const CAP_DAY = 10;

export function CostMock() {
  const max = 14;
  const total = DAYS.reduce((a, [x, y]) => a + x + y, 0);
  return (
    <Window title="Costs · last 14 days" meta="example project">
      <div className="p-4 md:p-5">
        <div className="flex items-end justify-between">
          <div>
            <p className="font-mono text-[11px] text-[#eceae3]/55">Spend</p>
            <p className="font-mono text-3xl tabular-nums text-[#eceae3]">${total.toFixed(2)}</p>
          </div>
          <p className="max-w-[13rem] text-right font-sans text-[13px] leading-5 text-[#eceae3]/70">Day 12 cost 3x a normal day. One planner looped.</p>
        </div>
        <div className="relative mt-5 flex h-44 items-end gap-1.5" role="img" aria-label="Daily spend by model for 14 days; day 12 is the highest at about 12 dollars">
          <div className="absolute inset-x-0 border-t border-dashed border-[#f4d44d]" style={{ bottom: `${(CAP_DAY / max) * 100}%` }} aria-hidden="true">
            <span className="absolute -top-5 right-0 font-mono text-[10px] text-[#f4d44d]">alert at $10 a day</span>
          </div>
          {DAYS.map(([a, b], i) => (
            <div key={i} className="flex flex-1 flex-col justify-end" aria-hidden="true">
              <div style={{ height: `${(b / max) * 176}px` }} className="bg-[#f4d44d]" />
              <div style={{ height: `${(a / max) * 176}px` }} className={i === 11 ? "bg-[#eceae3]" : "bg-[#eceae3]/55"} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-5 font-mono text-[11px] text-[#eceae3]/70">
          <span className="flex items-center gap-2"><span className="size-2 bg-[#eceae3]/60" />gpt-4.1</span>
          <span className="flex items-center gap-2"><span className="size-2 bg-[#f4d44d]" />gpt-4.1-mini</span>
        </div>
      </div>
    </Window>
  );
}

/** The same cause as a diff plus the prompt that hands it to a coding agent. */
export function FixMock() {
  const lines: [("-" | "+" | " "), string][] = [
    [" ", "export async function searchKb(query: string) {"],
    ["-", "  const client = new IndexClient(url);"],
    ["+", "  const client = sharedClient(url);"],
    ["-", "  return client.search(query);"],
    ["+", "  return retryOnce(() => client.search(query), isReset);"],
    [" ", "}"],
  ];
  return (
    <Window title="lib/search-kb.ts" meta="suggested change">
      <pre className="overflow-x-auto py-3 font-mono text-[12.5px] leading-6">
        {lines.map(([k, t], i) => (
          <code key={i} className={`block px-4 ${k === "+" ? "bg-[#f4d44d] text-[#090909]" : k === "-" ? "text-[#eceae3]/45 line-through decoration-[#eceae3]/30" : "text-[#eceae3]/80"}`}>
            {k === " " ? "  " : `${k} `}{t}
          </code>
        ))}
      </pre>
    </Window>
  );
}

export function AgentPromptMock() {
  return (
    <Window title="Copy for coding agent" meta="Claude Code · Cursor · Codex">
      <pre className="whitespace-pre-wrap p-4 font-mono text-[12px] leading-5 text-[#eceae3]/85">{`Fix the failure group "search_kb · ConnectionError" (486 runs).
Evidence: run_8f21 step 3, run_c36b step 3.
Cause: a new connection per call; idle ones are dropped after 30 s.
Change: reuse one IndexClient and retry once on a reset.
Then re-run the failing example and confirm step 3 passes.`}</pre>
    </Window>
  );
}
