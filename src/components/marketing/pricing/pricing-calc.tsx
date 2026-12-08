"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, planForSpans, plans } from "@/lib/pricing-plans";
import { H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { Icon } from "./pricing-hero";

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";

/** Four kinds of agent with typical monthly runs and steps per run; picking one sets both sliders. */
export const AGENTS = [
  { name: "Chatbot", what: "Short answers, few tool calls", runs: 2_000, steps: 4 },
  { name: "Support agent", what: "Looks up orders, searches docs", runs: 8_000, steps: 8 },
  { name: "Research agent", what: "Many searches per question", runs: 3_000, steps: 25 },
  { name: "Coding agent", what: "Reads, edits, runs tests", runs: 10_000, steps: 40 },
] as const;

/** Slider stops for runs a month: dense where small projects sit, wide where busy ones do. */
const RUN_STOPS = [100, 250, 500, 1_000, 2_000, 3_000, 5_000, 8_000, 10_000, 15_000, 20_000, 30_000, 50_000, 75_000, 100_000, 150_000, 250_000, 500_000];
const nearest = (runs: number) => RUN_STOPS.reduce((best, r, i) => (Math.abs(r - runs) < Math.abs(RUN_STOPS[best] - runs) ? i : best), 0);

/** The meter runs on a log scale from 1k to 5M spans, in 40 blocks. */
const BLOCKS = 40;
const LO = Math.log10(1_000), HI = Math.log10(5_000_000);
export const blockFor = (spans: number) => Math.round(Math.min(1, Math.max(0, (Math.log10(Math.max(spans, 1)) - LO) / (HI - LO))) * BLOCKS);

/** Spans for a month of runs, the plan that covers them and what that plan costs. */
export function estimate(runs: number, steps: number, interval: BillingInterval) {
  const spans = runs * steps;
  const plan = planForSpans(spans);
  return { spans, plan, price: plan ? formatPrice(monthlyPrice(plan, interval)) : "Custom" };
}

const fmt = (n: number) => n.toLocaleString("en-US");

function Slider({ label, value, min, max, onChange, shown }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; shown: string }) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className={`text-[#eceae3]/60 ${LABEL}`}>{label}</label>
        <output htmlFor={id} className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{shown}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        aria-valuetext={shown}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 h-8 w-full cursor-pointer appearance-none bg-transparent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] [&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#f4d44d] [&::-moz-range-track]:h-2 [&::-moz-range-track]:bg-[#eceae3]/20 [&::-webkit-slider-runnable-track]:h-2 [&::-webkit-slider-runnable-track]:bg-[#eceae3]/20 [&::-webkit-slider-thumb]:-mt-2 [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-[#f4d44d] [&::-webkit-slider-thumb]:shadow-[3px_3px_0_0_#eceae3]"
      />
    </div>
  );
}

/** One long pixel meter with each plan's limit marked on it, filled up to the estimate. */
function Meter({ spans }: { spans: number }) {
  const filled = blockFor(spans);
  return (
    <div aria-hidden="true">
      <div className="grid grid-cols-[repeat(40,minmax(0,1fr))] gap-[3px]">
        {Array.from({ length: BLOCKS }, (_, i) => (
          <span
            key={i}
            className={`h-10 transition-colors duration-200 motion-reduce:transition-none md:h-14 ${i < filled - 1 ? "bg-[#090909]" : i === filled - 1 ? "border-2 border-[#090909] bg-[#f4d44d]" : "bg-[#090909]/[0.08]"}`}
            style={{ transitionDelay: `${i * 8}ms` }}
          />
        ))}
      </div>
      <div className="relative mt-2 h-10">
        {plans.map((p) => (
          <span key={p.id} className="absolute top-0 flex -translate-x-full flex-col items-end" style={{ left: `${(blockFor(p.spanLimit) / BLOCKS) * 100}%` }}>
            <span className="h-3 w-0.5 bg-[#090909]" />
            <span className={`mt-1 whitespace-nowrap ${LABEL}`}>{p.name}<span className="max-sm:hidden"> · {p.spans}</span></span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * The price calculator: pick a kind of agent or move the two sliders (runs a month, steps per run),
 * and the meter fills to the spans that makes, with each plan's limit marked on it. The plan that
 * covers it, its price for the chosen billing period and its way in sit under the meter.
 */
export function PricingCalc({ interval }: { interval: BillingInterval }) {
  const [agent, setAgent] = useState<number | null>(1);
  const [runs, setRuns] = useState<number>(AGENTS[1].runs);
  const [steps, setSteps] = useState<number>(AGENTS[1].steps);
  const { spans, plan, price } = estimate(runs, steps, interval);
  const pick = (i: number) => {
    setAgent(i);
    setRuns(AGENTS[i].runs);
    setSteps(AGENTS[i].steps);
  };
  const way = !plan
    ? { href: "/contact", text: "Talk to us" }
    : plan.id === "free"
      ? { href: appHref("/sign-up"), text: "Start free" }
      : { href: appHref(pricingCheckoutHref(plan.id, interval)), text: `Get ${plan.name}` };

  return (
    <section id="calculator" aria-labelledby="calc-title" className="scroll-mt-16 px-0 py-16 text-[#090909] md:py-20">
      <div className={WRAP}>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] lg:items-end lg:gap-14">
          <h2 id="calc-title" className={H2}>What will my agent cost<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">?</span></h2>
          <p className="max-w-md text-[16px] leading-7 text-black/70 lg:justify-self-end">
            A span is one step your agent takes: a model call, a tool call, a search. Runs times steps is your month.
          </p>
        </div>

        <div className="mt-10 grid border-2 border-[#090909] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)]">
          <div className="grid content-start gap-8 bg-[#090909] p-6 text-[#eceae3] md:p-8">
            <div role="radiogroup" aria-label="Kind of agent" className="grid grid-cols-2 gap-2">
              {AGENTS.map((a, i) => (
                <button
                  key={a.name}
                  type="button"
                  role="radio"
                  aria-checked={agent === i}
                  onClick={() => pick(i)}
                  className={`min-h-16 border-2 px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${agent === i ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]/25 hover:border-[#eceae3]/70"}`}
                >
                  <span className="block text-[15px] font-medium">{a.name}</span>
                  <span className="block text-[12px] leading-4 opacity-65">{a.what}</span>
                </button>
              ))}
            </div>
            <Slider label="Runs a month" value={nearest(runs)} min={0} max={RUN_STOPS.length - 1} shown={fmt(runs)} onChange={(i) => { setAgent(null); setRuns(RUN_STOPS[i]); }} />
            <Slider label="Steps per run" value={steps} min={1} max={60} shown={String(steps)} onChange={(v) => { setAgent(null); setSteps(v); }} />
          </div>

          <div className="grid content-between gap-10 bg-[#eceae3] p-6 md:p-8">
            <p className="sr-only" role="status">{`${fmt(spans)} spans a month: ${plan ? `${plan.name}, ${price} a month` : "Enterprise, custom price"}.`}</p>
            <div>
              <p className={`text-black/55 ${LABEL}`}>{fmt(runs)} runs × {steps} steps</p>
              <p className="mt-3 flex flex-wrap items-end gap-x-4 font-pixel leading-[0.85] tracking-[-0.07em]">
                <span className="text-[clamp(3rem,6vw,5.5rem)]">{fmt(spans)}</span>
                <span className="pb-1 text-[clamp(1.4rem,2.4vw,2rem)] tracking-[-0.05em]">spans a month</span>
              </p>
            </div>
            <Meter spans={spans} />
            <div className="grid items-center gap-5 border-t-2 border-[#090909] pt-6 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="flex items-center gap-4">
                <span className="text-[#090909]"><Icon id={plan?.id ?? "enterprise"} size={44} yellow="#090909" /></span>
                <div>
                  <p className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">
                    {plan ? plan.name : "Enterprise"} <span className="text-black/45">{price}{plan ? " / mo" : ""}</span>
                  </p>
                  <p className="mt-1 text-[14px] text-black/65">
                    {!plan ? "Past the Team plan. We size custom volume with you." : plan.id === "free" ? "Free covers it. No card needed." : `${plan.name} covers up to ${plan.spans} spans a month.`}
                  </p>
                </div>
              </div>
              <Link href={way.href} className={plan && plan.id !== "free" ? primary("cream") : secondary("cream")}>
                {way.text} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
