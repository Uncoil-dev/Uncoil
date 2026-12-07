"use client";

import { useState } from "react";
import { Fig, Frame, Mark, Section, kitSprite } from "./base";

/** The four stations from a found cause to a passing run. Each one opens the thing you would see there. */
const STATIONS = [
  { n: "01", name: "Cause found" },
  { n: "02", name: "Copied as a prompt" },
  { n: "03", name: "Code changed" },
  { n: "04", name: "Step passes" },
] as const;

const DIFF: readonly (readonly ["+" | "-" | " ", string])[] = [
  [" ", "export async function searchKb(query: string) {"],
  ["-", "  const client = new IndexClient(url);"],
  ["+", "  const client = sharedClient(url);"],
  ["-", "  return client.search(query);"],
  ["+", "  return retryOnce(() => client.search(query), isReset);"],
  [" ", "}"],
];

function Panel({ i }: { i: number }) {
  if (i === 0)
    return (
      <div className="space-y-3 font-sans text-[15px] leading-6">
        <p>The index client opens a new connection for every call. The pool drops idle connections after 30 s, so the first call after a quiet minute is reset.</p>
        <p className="border-l-4 border-[#eceae3] pl-3">Evidence: run_8f21 step 3, run_c36b step 3, run_a901 step 5. All reset on the first call after idle.</p>
      </div>
    );
  if (i === 1)
    return (
      <pre className="whitespace-pre-wrap font-mono text-[12.5px] leading-6">{`Fix the failure group "search_kb · ConnectionError" (486 runs).
Evidence: run_8f21 step 3, run_c36b step 3.
Cause: a new connection per call; idle ones are dropped after 30 s.
Change: reuse one IndexClient and retry once on a reset.
Then re-run the failing example and confirm step 3 passes.`}</pre>
    );
  if (i === 2)
    return (
      <pre className="overflow-x-auto font-mono text-[12.5px] leading-6">
        {DIFF.map(([k, t], x) => (
          <code key={x} className={`-mx-4 block px-4 md:-mx-5 md:px-5 ${k === "+" ? "bg-[#eceae3] text-[#090909]" : k === "-" ? "text-[#eceae3]/50 line-through" : ""}`}>{k === " " ? "  " : `${k} `}{t}</code>
        ))}
      </pre>
    );
  return (
    <div className="font-mono text-[12.5px]">
      {[["classify_intent", "0.52 s"], ["search_kb", "0.41 s"], ["plan_next", "0.66 s"], ["draft_answer", "0.92 s"]].map(([a, b]) => (
        <p key={a} className="flex justify-between border-b border-[#eceae3]/20 py-2"><span>{a}</span><span className="text-[#eceae3]/70">{b}</span></p>
      ))}
      <p className="mt-4 bg-[#eceae3] px-3 py-2 text-[#090909]">search_kb passed on the first call.</p>
    </div>
  );
}

/** Cause to fix: four numbered stations; pick one to see what is in your hands there. */
export function FixSection() {
  const [at, setAt] = useState(0);
  return (
    <Section
      id="fix" on="ink" layout="flip" art={kitSprite("loops")}
      title={<>Paste the cause. <Mark>Ship</Mark> the fix.</>}
      text="Each cause arrives with its evidence and a prompt for Claude Code, Cursor or Codex. Your agent makes the change, and you re-run the failing example."
      href="/product/failures"
      link="How failures are grouped"
    >
      <Frame title={`${STATIONS[at].n} · ${STATIONS[at].name}`} meta="search_kb">
        <div role="tablist" aria-label="Steps from cause to fix" className="mb-5 grid grid-cols-4 gap-2">
          {STATIONS.map((s, i) => (
            <button key={s.n} role="tab" type="button" aria-selected={i === at} onClick={() => setAt(i)} className={`border-2 border-[#eceae3] py-2 font-mono text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${i === at ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"}`}>{s.n}</button>
          ))}
        </div>
        <div className="min-h-[13rem]" role="tabpanel" aria-live="polite"><Panel i={at} /></div>
      </Frame>
      <Fig>One cause, four stops</Fig>
    </Section>
  );
}
