"use client";

import { useState } from "react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { CAP, STEPS } from "../new-sections/guard-run";
import { Fig, Frame, Mark, Section } from "./base";
import { CostFrame, EvidenceFrame } from "./more-a";
import type { LiveFacts } from "./live";

const free = plans.find((p) => p.id === "free")!;

/** The proof strip under the hero: only facts that are true today, and the one line that removes the fear of trying. */
export function ProofSection({ live }: { live: LiveFacts | null }) {
  const cells = [
    ["MIT", "Public code on GitHub"],
    [free.spans, "Free spans a month"],
    ["5", "Frameworks traced: OpenAI, Anthropic, LangChain, Vercel AI SDK, OpenTelemetry"],
    [live?.release ?? "Daily", live ? `Latest release, ${live.date}` : "A release goes out every day there is something to ship"],
  ] as const;
  return (
    <section id="proof" aria-label="Facts" className="bg-[#090909] px-5 py-[60px] text-[#eceae3] md:px-10">
      <div className="mx-auto w-full max-w-[1280px]">
        <dl className="grid border-2 border-[#eceae3] shadow-[6px_6px_0_0_rgb(236_234_227/0.3)] sm:grid-cols-2 lg:grid-cols-4">
          {cells.map(([a, b], i) => (
            <div key={a + i} className="border-b-2 border-[#eceae3] p-5 last:border-b-0 sm:border-r-2 sm:even:border-r-0 lg:border-b-0 lg:border-r-2 lg:even:border-r-2 lg:last:border-r-0">
              <dt className="font-sans text-3xl font-semibold tracking-[-0.03em]">{a}</dt>
              <dd className="mt-2 font-sans text-[15px] leading-6 text-[#eceae3]/85">{b}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <a href={appHref("/sign-up")} className="inline-flex min-h-12 items-center border-2 border-[#eceae3] bg-[#f4d44d] px-6 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">Start free</a>
          <p className="font-sans text-base">Free. No card. {free.spans} spans a month.</p>
        </div>
      </div>
    </section>
  );
}

const SPAN_ROWS = [["classify_intent", 0, 11, false], ["search_kb", 13, 44, true], ["plan_next", 58, 14, false], ["search_kb", 73, 6, true], ["draft_answer", 80, 19, false]] as const;

function TraceFrame() {
  return (
    <Frame title="Run support_agent · run_8f21" meta="4.82 s · 2 errors">
      <ul className="space-y-1 font-mono text-[12px]">
        {SPAN_ROWS.map(([n, s, l, bad], i) => (
          <li key={i} className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3 py-1.5">
            <span className={bad ? "font-semibold underline decoration-2 underline-offset-4" : ""}>{n}</span>
            <span className="relative block h-3 bg-[#eceae3]/12"><span className="absolute inset-y-0 bg-[#eceae3]" style={{ left: `${s}%`, width: `${l}%`, opacity: bad ? 1 : 0.5 }} /></span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

function StopFrame() {
  const spent = STEPS.reduce((a, s) => a + s.cost, 0);
  return (
    <Frame title="Run planner_7f3a" meta="Stopped by the guard">
      <p className="font-sans text-4xl font-semibold tabular-nums">${spent.toFixed(2)} <span className="text-lg font-normal text-[#eceae3]/75">of a ${CAP.toFixed(2)} cap</span></p>
      <div className="mt-4 h-4 bg-[#eceae3]/15"><div className="h-full bg-[#eceae3]" style={{ width: `${(spent / CAP) * 100}%` }} /></div>
      <p className="mt-4 font-sans text-[15px] leading-6">Step {STEPS.length + 1} never started: the next call would have crossed the cap.</p>
    </Frame>
  );
}

const QUESTIONS = [
  ["What did my agent actually do?", "Every model call, tool call and retrieval on one time axis.", <TraceFrame key="t" />],
  ["Why did this run fail?", "The cause, the runs that prove it and a fix.", <EvidenceFrame key="e" />],
  ["What is it costing me?", "Spend per day and per model.", <CostFrame key="c" />],
  ["Can I stop it in time?", "A cap that refuses the step that would cross it.", <StopFrame key="s" />],
] as const;

/** Four buyer questions as tabs; each one is answered with the product's own picture. */
export function QuestionTabs() {
  const [i, setI] = useState(0);
  return (
    <Section id="questions" on="ink" layout="flip" title={<>Four questions, <Mark>four</Mark> answers.</>} text="These are the four things you ask when an agent misbehaves. Pick one and see what Uncoil shows." href="/demo/project/tracing" link="Try it in the live demo">
      <div role="tablist" aria-label="Questions" className="mb-6 grid gap-2 sm:grid-cols-2">
        {QUESTIONS.map(([q], n) => (
          <button key={q} role="tab" type="button" aria-selected={n === i} onClick={() => setI(n)} className={`border-2 border-[#eceae3] px-4 py-3 text-left font-sans text-[15px] font-semibold leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${n === i ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"}`}>{q}</button>
        ))}
      </div>
      <div role="tabpanel" aria-live="polite">{QUESTIONS[i][2]}</div>
      <Fig>{QUESTIONS[i][1]}</Fig>
    </Section>
  );
}

/** The product is alive: the latest release and when it shipped, read from GitHub. Empty values are marked, never invented. */
export function LiveSection({ live }: { live: LiveFacts | null }) {
  const rows = [["Latest release", live?.release ?? "Not loaded"], ["Shipped", live?.date ?? "Not loaded"], ["GitHub stars", live?.stars != null ? live.stars.toLocaleString("en-US") : "Not loaded"], ["Releases", "A new one every day there is something to ship"]];
  return (
    <Section id="live" on="cream" layout="center" title={<>Shipped <Mark>this</Mark> week.</>} text="The facts below are read from GitHub when the page is built, so nobody has to remember to update them. If GitHub cannot be reached they say so." href="/changelog" link="The changelog">
      <Frame title="github.com/Uncoil-dev/Uncoil" meta={live ? "Live" : "Offline"}>
        <dl className="divide-y divide-[#eceae3]/25 font-sans text-[15px]">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3"><dt className="text-[#eceae3]/75">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}
        </dl>
      </Frame>
      <Fig note={live ? "Read from GitHub" : "Could not reach GitHub"}>Facts about the project</Fig>
    </Section>
  );
}
