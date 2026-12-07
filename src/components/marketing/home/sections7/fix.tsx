"use client";

import { useState } from "react";
import { BODY, H2, LABEL } from "../ui";
import { Fig, Go, Ground, boxClass } from "./base";

/** The four stations from a found cause to a passing run. Each one opens the thing you would see there. */
const STATIONS = [
  { n: "01", name: "Cause found", sub: "in Uncoil" },
  { n: "02", name: "Copied as a prompt", sub: "one click" },
  { n: "03", name: "Code changed", sub: "by your agent" },
  { n: "04", name: "Step passes", sub: "on the re-run" },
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
      <div className="space-y-4 text-[15px] leading-6">
        <p className={LABEL}>Cause · search_kb · 486 runs</p>
        <p>The index client opens a new connection for every call. The pool drops idle connections after 30 s, so the first call after a quiet minute is reset.</p>
        <p className="border-l-4 border-[#f4d44d] pl-3">Evidence: run_8f21 step 3, run_c36b step 3, run_a901 step 5. All reset on the first call after idle.</p>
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
          <code key={x} className={`-mx-4 block px-4 md:-mx-5 md:px-5 ${k === "+" ? "bg-[#f4d44d] text-[#090909]" : k === "-" ? "text-[#eceae3]/50 line-through" : ""}`}>
            {k === " " ? "  " : `${k} `}{t}
          </code>
        ))}
      </pre>
    );
  return (
    <div className="font-mono text-[12.5px]">
      <p className={LABEL}>Re-run · run_91b2</p>
      {[["classify_intent", "0.52 s"], ["search_kb", "0.41 s"], ["plan_next", "0.66 s"], ["draft_answer", "0.92 s"]].map(([a, b]) => (
        <p key={a} className="mt-2 flex justify-between border-b border-[#eceae3]/20 pb-2"><span><span className="mr-3 text-[#f4d44d]">■</span>{a}</span><span className="text-[#eceae3]/70">{b}</span></p>
      ))}
      <p className="mt-4 bg-[#f4d44d] px-3 py-2 text-[#090909]">Step 2, search_kb: passed on the first call.</p>
    </div>
  );
}

/** Cause to fix: four labelled stations along a pixel line; pick one to see what is in your hands there. */
export function FixSection({ n = "03" }: { n?: string }) {
  const [at, setAt] = useState(0);
  return (
    <Ground id="fix" on="ink" n={n} label="From cause to fix">
      <h2 id="fix-title" className={`max-w-[16ch] ${H2}`}>Paste the cause. Ship the fix.</h2>
      <p className={`mt-6 max-w-[34rem] ${BODY}`}>Each cause arrives with its evidence and a prompt for Claude Code, Cursor or Codex. Your agent makes the change, and you re-run the failing example.</p>
      <div className="relative mt-12">
        <span className="absolute inset-x-0 top-[33px] hidden h-[3px] bg-[#eceae3] md:block" aria-hidden="true" />
        <ol className="relative grid gap-3 md:grid-cols-4 md:gap-6" aria-label="Steps from cause to fix">
          {STATIONS.map((s, i) => {
            const on = i === at;
            return (
              <li key={s.n}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setAt(i)}
                  className="group flex w-full items-center gap-4 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:flex-col md:items-start md:gap-3"
                >
                  <span className={`flex size-[68px] shrink-0 items-center justify-center border-2 border-[#eceae3] font-pixel text-4xl leading-none transition-colors duration-200 ${on ? "bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]" : "bg-[#090909] group-hover:bg-[#eceae3] group-hover:text-[#090909]"}`}>{s.n}</span>
                  <span>
                    <span className="block text-lg font-semibold leading-6">{s.name}</span>
                    <span className={`block ${LABEL} text-[#eceae3]/65`}>{s.sub}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <div className={`mt-10 min-h-[15rem] bg-[#090909] ${boxClass("ink", true)}`}>
        <p className={`flex justify-between border-b-2 border-[#eceae3] px-4 py-3 md:px-5 ${LABEL}`}>
          <span>{STATIONS[at].n} · {STATIONS[at].name}</span>
          <span>search_kb · ConnectionError</span>
        </p>
        <div className="p-4 md:p-5" aria-live="polite"><Panel i={at} /></div>
      </div>
      <Fig n={3} on="ink">One cause, four stops</Fig>
      <Go href="/product/failures" on="ink">How failures are grouped</Go>
    </Ground>
  );
}
