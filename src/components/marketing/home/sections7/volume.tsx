"use client";

import { useState } from "react";
import { appHref } from "@/lib/app-links";
import { plans, planForSpans } from "@/lib/pricing-plans";
import { Fig, Frame, Mark, Section } from "./base";
import { DAYS, monthlySpans } from "./logic";

const LO = 3; // log10 of the left end of the track: 1,000 spans
const HI = 6.4; // log10 of the right end: about 2.5 million spans
const at = (spans: number) => `${Math.min(100, Math.max(0, ((Math.log10(Math.max(spans, 1)) - LO) / (HI - LO)) * 100))}%`;
const fmt = (n: number) => n.toLocaleString("en-US");

/** Price at your volume: two sliders turn runs a day and steps per run into spans a month and the plan that covers them. */
export function VolumeSection() {
  const [runsLog, setRunsLog] = useState(2.4); // 10^2.4 ≈ 250 runs a day
  const [steps, setSteps] = useState(8);
  const runs = Math.round(10 ** runsLog);
  const spans = monthlySpans(runs, steps);
  const plan = planForSpans(spans);
  return (
    <Section
      id="volume" on="cream" layout="flip"
      title={<>What does it <Mark>cost</Mark> me?</>}
      text="Plans are sized by spans. A span is one recorded step: a model call, a tool call or a retrieval. Say how busy your agent is and see which plan holds it."
      href="/pricing"
      link="Compare every plan"
    >
      <Frame title="Your volume" meta={`${fmt(runs)} runs × ${steps} steps × ${DAYS} days`}>
        <div className="grid gap-5 font-sans text-[15px] sm:grid-cols-2">
          <label className="block">Runs a day: <strong>{fmt(runs)}</strong>
            <input type="range" min={1} max={4.3} step={0.05} value={runsLog} onChange={(e) => setRunsLog(Number(e.target.value))} aria-valuetext={`${fmt(runs)} runs a day`} className="mt-3 block h-6 w-full cursor-pointer accent-[#eceae3]" />
          </label>
          <label className="block">Steps in a run: <strong>{steps}</strong>
            <input type="range" min={2} max={40} step={1} value={steps} onChange={(e) => setSteps(Number(e.target.value))} className="mt-3 block h-6 w-full cursor-pointer accent-[#eceae3]" />
          </label>
        </div>
        <p className="mt-7 font-sans text-4xl font-semibold tracking-[-0.03em] tabular-nums md:text-5xl">{fmt(spans)} <span className="text-xl font-normal tracking-normal text-[#eceae3]/80">spans a month</span></p>
        <div className="relative mt-12 h-[3px] bg-[#eceae3]/35" role="img" aria-label={`${fmt(spans)} spans a month. ${plan ? `The ${plan.name} plan covers it.` : "Above Team: talk to us about Enterprise."}`}>
          {plans.map((p) => (
            <span key={p.id} className="absolute -top-2 h-[19px] w-[3px] bg-[#eceae3]" style={{ left: at(p.spanLimit) }}>
              <span className="absolute bottom-6 right-1 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75">{p.name} · {p.spans}</span>
            </span>
          ))}
          <span className="absolute -top-3 size-[27px] -translate-x-1/2 border-2 border-[#090909] bg-[#eceae3] transition-[left] duration-150" style={{ left: at(spans) }} />
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[#eceae3]/25 pt-5">
          <p className="font-sans text-lg font-semibold">{plan ? `${plan.name}: ${plan.monthly === 0 ? "free" : `$${plan.monthly} a month`}` : "Enterprise: talk to us"}</p>
          <a href={appHref("/sign-up")} className="inline-flex min-h-11 items-center border-2 border-[#eceae3] px-5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]">Start free</a>
        </div>
      </Frame>
      <Fig note="Plan limits from the pricing page">Your numbers against our plans</Fig>
    </Section>
  );
}
