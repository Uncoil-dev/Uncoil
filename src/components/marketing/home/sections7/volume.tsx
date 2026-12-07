"use client";

import { useState } from "react";
import { appHref } from "@/lib/app-links";
import { plans, planForSpans } from "@/lib/pricing-plans";
import { BODY, H2, LABEL, primary } from "../ui";
import { DAYS, monthlySpans } from "./logic";
import { Fig, Go, Ground, boxClass } from "./base";

const LO = 3; // log10 of the left end of the track: 1,000 spans
const HI = 6.4; // log10 of the right end: about 2.5 million spans

const at = (spans: number) => `${Math.min(100, Math.max(0, ((Math.log10(Math.max(spans, 1)) - LO) / (HI - LO)) * 100))}%`;
const fmt = (n: number) => n.toLocaleString("en-US");

/** Price at your volume: two sliders turn runs a day and steps per run into spans a month and the plan that covers them. */
export function VolumeSection({ n = "06" }: { n?: string }) {
  const [runsLog, setRunsLog] = useState(2.4); // 10^2.4 ≈ 250 runs a day
  const [steps, setSteps] = useState(8);
  const runs = Math.round(10 ** runsLog);
  const spans = monthlySpans(runs, steps);
  const plan = planForSpans(spans);
  return (
    <Ground id="volume" on="cream" n={n} label="Your volume">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)] lg:gap-14">
        <div>
          <h2 id="volume-title" className={`max-w-[11ch] ${H2}`}>What does it cost me?</h2>
          <p className={`mt-6 max-w-[30rem] ${BODY}`}>Plans are sized by spans. A span is one recorded step: a model call, a tool call or a retrieval. Tell us how busy your agent is and see which plan holds it.</p>
          <Go href="/pricing" on="cream">Compare every plan</Go>
        </div>
        <div>
          <div className={`bg-[#090909] text-[#eceae3] ${boxClass("cream", true)}`}>
            <div className="grid gap-6 p-4 sm:grid-cols-2 md:p-5">
              <label className="block">
                <span className={`flex justify-between ${LABEL}`}><span>Runs a day</span><span className="text-[#f4d44d]">{fmt(runs)}</span></span>
                <input type="range" min={1} max={4.3} step={0.05} value={runsLog} onChange={(e) => setRunsLog(Number(e.target.value))} aria-valuetext={`${fmt(runs)} runs a day`} className="mt-3 block h-6 w-full cursor-pointer accent-[#f4d44d]" />
              </label>
              <label className="block">
                <span className={`flex justify-between ${LABEL}`}><span>Steps in a run</span><span className="text-[#f4d44d]">{steps}</span></span>
                <input type="range" min={2} max={40} step={1} value={steps} onChange={(e) => setSteps(Number(e.target.value))} className="mt-3 block h-6 w-full cursor-pointer accent-[#f4d44d]" />
              </label>
            </div>
            <div className="border-t-2 border-[#eceae3] p-4 md:p-5">
              <p className={LABEL}>{fmt(runs)} runs × {steps} steps × {DAYS} days</p>
              <p className="mt-2 font-pixel text-5xl leading-none tracking-[-0.06em] md:text-6xl">{fmt(spans)} <span className="text-2xl md:text-3xl">spans a month</span></p>
              <div className="relative mt-10 h-[3px] bg-[#eceae3]/40" role="img" aria-label={`${fmt(spans)} spans a month. ${plan ? `The ${plan.name} plan covers it.` : "This is above Team: talk to us about Enterprise."}`}>
                {plans.map((p) => (
                  <span key={p.id} className="absolute -top-2 h-[19px] w-[3px] bg-[#eceae3]" style={{ left: at(p.spanLimit) }}>
                    <span className={`absolute bottom-6 right-1 whitespace-nowrap ${LABEL} text-[#eceae3]/75`}>{p.name} · {p.spans}</span>
                  </span>
                ))}
                <span className="absolute -top-3 size-[27px] -translate-x-1/2 border-2 border-[#090909] bg-[#f4d44d] transition-[left] duration-150" style={{ left: at(spans) }} />
              </div>
              <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
                <p className="text-lg font-semibold">{plan ? `${plan.name}: ${plan.monthly === 0 ? "free" : `$${plan.monthly} a month`}` : "Enterprise: talk to us"}</p>
                <a href={appHref("/sign-up")} className={`${primary("ink")} min-h-11 px-5`}>Start free</a>
              </div>
            </div>
          </div>
          <Fig n={5} on="cream">Your numbers, our plan limits</Fig>
        </div>
      </div>
    </Ground>
  );
}
