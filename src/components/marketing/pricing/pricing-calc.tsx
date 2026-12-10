"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { pricingCheckoutHref, type BillingInterval } from "@/lib/billing-links";
import { formatPrice, monthlyPrice, planForSpans, plans } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { useCalm } from "@/components/marketing/home/use-calm";
import { LABEL, primary } from "@/components/marketing/home/ui";

type T = ReturnType<typeof getCopy>["pricing"];

/** The track runs from 1,000 to 2,000,000 spans on a log scale, so every plan gets room. */
const LOW = 3;
const HIGH = Math.log10(2_000_000);
const COLS = 60;
const at = (spans: number) => Math.min(1, Math.max(0, (Math.log10(Math.max(spans, 1000)) - LOW) / (HIGH - LOW)));
const STAGES = [...plans.map((p) => ({ id: p.id, name: p.name, upTo: p.spanLimit })), { id: "enterprise", name: "Enterprise", upTo: 2_000_000 }] as const;

const RUNS = [500, 1000, 2000, 3000, 5000, 10_000, 25_000, 50_000, 100_000, 150_000, 250_000, 500_000];
const STEPS = [2, 3, 4, 5, 6, 8, 10, 12, 14, 20, 30];
const n = (v: number) => v.toLocaleString("en-US");

function Slider({ label, values, index, onIndex, id }: { label: string; values: readonly number[]; index: number; onIndex: (i: number) => void; id: string }) {
  return (
    <div>
      <div className={`flex items-baseline justify-between ${LABEL}`}>
        <label htmlFor={id} className="text-[#eceae3]/60">{label}</label>
        <span className="font-mono text-[15px] normal-case tracking-normal text-[#eceae3]">{n(values[index])}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={values.length - 1}
        step={1}
        value={index}
        onChange={(e) => onIndex(Number(e.target.value))}
        aria-valuetext={n(values[index])}
        className="mt-3 h-2 w-full cursor-pointer appearance-none bg-[#eceae3]/15 accent-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[#090909] [&::-moz-range-thumb]:bg-[#f4d44d] [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[#090909] [&::-webkit-slider-thumb]:bg-[#f4d44d]"
      />
    </div>
  );
}

/**
 * The calculator on a dark band: runs a month and steps per run make the month's spans, shown as a
 * row of pixel blocks across a track where each plan holds its own stretch. The plan that covers
 * the month lights up and its price reads large. When the section comes into view the blocks fill
 * once to a support bot's month; after that the sliders and examples move it.
 */
export function PricingCalc({ t, interval }: { t: T; interval: BillingInterval }) {
  const calm = useCalm();
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const [runs, setRuns] = useState(RUNS.indexOf(25_000));
  const [steps, setSteps] = useState(STEPS.indexOf(8));
  const spans = RUNS[runs] * STEPS[steps];
  const plan = planForSpans(spans);
  const fill = Math.round(at(spans) * COLS);
  // The blocks count up to the month's spans once, then follow the sliders at once.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (calm || !seen) return;
    if (shown === fill) return;
    const step = setTimeout(() => setShown((s) => s + Math.sign(fill - s)), shown === 0 ? 200 : 22);
    return () => clearTimeout(step);
  }, [calm, seen, shown, fill]);
  const blocks = calm ? fill : shown;
  const lit = blocks === fill ? (plan?.id ?? "enterprise") : null;

  const preset = (r: number, s: number) => {
    const ri = RUNS.indexOf(r);
    const si = STEPS.indexOf(s);
    if (ri >= 0) setRuns(ri);
    if (si >= 0) setSteps(si);
  };

  const price = plan ? formatPrice(monthlyPrice(plan, interval)) : t.calc.custom;
  const href = !plan ? "/contact" : plan.id === "free" ? appHref("/sign-up") : appHref(pricingCheckoutHref(plan.id, interval));
  const action = !plan ? t.calc.talk : plan.id === "free" ? t.startFree : t.getPlan(plan.name);

  return (
    <section ref={ref} id="calculator" className="relative isolate scroll-mt-16 overflow-hidden bg-[#090909] px-5 py-16 text-[#eceae3] md:px-10 md:py-24" aria-labelledby="calc-title">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
          <div>
            <h2 id="calc-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
              What would I pay?
              <span className="block text-[#eceae3]/40">Slide to your month.</span>
            </h2>
            <div className="mt-10 flex flex-wrap items-end gap-x-6 gap-y-2" aria-live="polite">
              <p className="font-pixel text-[clamp(4rem,8vw,7rem)] leading-[0.8] tracking-[-0.08em]">{price}</p>
              {plan && <p className={`pb-2 text-[#eceae3]/55 ${LABEL}`}>{t.perMonth}</p>}
              <p className="w-full pt-3 text-lg leading-7 text-[#eceae3]/80">
                {t.calc.summary(n(RUNS[runs]), STEPS[steps])} = {n(spans)} spans a month.{" "}
                <span className="text-[#eceae3]/55">{!plan ? t.calc.over : plan.id === "free" ? t.calc.fitsFree : t.calc.covers(plan.name, plan.spans)}</span>
              </p>
            </div>
            <Link href={href} className={`mt-8 ${primary("ink")}`}>
              {action} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid content-start gap-8 border-2 border-[#eceae3]/20 p-6 md:p-8">
            <Slider id="calc-runs" label={t.calc.runs} values={RUNS} index={runs} onIndex={setRuns} />
            <Slider id="calc-steps" label={t.calc.steps} values={STEPS} index={steps} onIndex={setSteps} />
            <div>
              <p className={`text-[#eceae3]/60 ${LABEL}`}>{t.calc.examples}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {t.calc.presets.map(([name, r, s]) => {
                  const on = RUNS[runs] === r && STEPS[steps] === s;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => preset(r, s)}
                      className={`min-h-11 border-2 px-3 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${on ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]/30 hover:border-[#eceae3]"}`}
                    >
                      {name} <span className="opacity-60">· {t.calc.summary(n(r), s)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* The track: one block per step of the log scale, each plan's stretch named under it. */}
        <div className="mt-14" aria-hidden="true">
          <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}>
            {Array.from({ length: COLS }, (_, i) => (
              <span key={i} className={`h-6 transition-colors duration-150 md:h-8 ${i < blocks ? (i === fill - 1 && blocks === fill ? "bg-[#f4d44d]" : "bg-[#eceae3]") : "bg-[#eceae3]/10"}`} />
            ))}
          </div>
          <div className="relative mt-3 h-12">
            {STAGES.map((s, i) => {
              const from = i === 0 ? 0 : at(STAGES[i - 1].upTo);
              const to = at(s.upTo);
              const on = lit === s.id;
              // The last stretch is short, so its name hangs from its right edge instead.
              const last = i === STAGES.length - 1;
              return (
                <div key={s.id} className={`absolute top-0 whitespace-nowrap transition-colors duration-300 ${last ? "right-0 border-r-2 pr-2 text-right" : "border-l-2 pl-2"} ${on ? "border-[#f4d44d] text-[#eceae3]" : "border-[#eceae3]/25 text-[#eceae3]/45"}`} style={last ? undefined : { left: `${from * 100}%`, width: `${(to - from) * 100}%` }}>
                  <p className="font-pixel text-[clamp(0.95rem,1.6vw,1.4rem)] leading-none tracking-[-0.04em]">
                    {last ? (
                      <>
                        <span className="sm:hidden">More</span>
                        <span className="hidden sm:inline">{s.name}</span>
                      </>
                    ) : (
                      s.name
                    )}
                  </p>
                  <p className={`mt-1 hidden sm:block ${LABEL}`}>{s.id === "enterprise" ? "More" : `To ${STAGES[i].upTo >= 1_000_000 ? `${s.upTo / 1_000_000}m` : `${s.upTo / 1000}k`}`}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
