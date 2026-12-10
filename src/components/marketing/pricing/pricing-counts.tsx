"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { PAID_GRACE } from "@/lib/plan-limits";
import { plans } from "@/lib/pricing-plans";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { useCalm } from "@/components/marketing/home/use-calm";

const TRACE = "/images/product-screens/trace-2.webp";
const USAGE = "/images/product-screens/usage-2.webp";
const pro = plans.find((p) => p.id === "pro")!;
const buffer = Math.round(PAID_GRACE * 100);

/** Each answer as real screens, layered: a wide strip at the back and the part that answers, larger, in front. */
const VIEWS: readonly ReactNode[] = [
  <div key="span" className="relative">
    <Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 70, w: 1240, h: 66 }} mark={{ x: 618, y: 84, w: 98, h: 40 }} alt="A run's header: 1.98 s, $0.00332, 1.9K tokens, 5 steps." className="border-2 border-[#eceae3]/25" />
    <div className="relative -mb-8 ml-auto mt-4 w-[86%] border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6">
      <Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 396, w: 1070, h: 400 }} alt="The run's steps: two model calls and two tool calls under the order-status agent. Each one is a span." />
    </div>
  </div>,
  <div key="fail" className="relative">
    <Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 136, w: 1240, h: 66 }} alt="The run is marked failed at lookup_order with a ValidationError." className="border-2 border-[#eceae3]/25" />
    <div className="relative -mb-8 ml-auto mt-4 w-[86%] border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6">
      <Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 470, w: 1070, h: 326 }} mark={{ x: 6, y: 632, w: 1060, h: 76 }} alt="The failed lookup_order step sits in the run like any other step, and counts as one span." />
    </div>
  </div>,
  <div key="limit" className="relative">
    <div className="relative -mb-8 border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6">
      <Shot src={USAGE} w={1840} h={598} crop={{ x: 0, y: 0, w: 1840, h: 598 }} mark={{ x: 1226, y: 212, w: 572, h: 136 }} alt={`The Billing page's span meter on Pro, past ${pro.spans} spans: the hatched ${buffer}% buffer still takes data, then new data pauses until the month resets.`} />
    </div>
  </div>,
];

const QUESTIONS = [
  { tag: "A span", q: "What uses up my limit?", a: "Spans, and nothing else. One span is one step: a model call, a tool call, a retrieval. A run with five steps is five spans. Scores and code checks are free." },
  { tag: "Failures", q: "Do failed steps and retries count?", a: "Yes, each try is a step, so the failure you want to see is on the record. To send less from a busy agent, set a sample rate in the SDK." },
  { tag: "The limit", q: "What happens when I run out?", a: `Free stops saving new data until the month resets. Pro and Team get a ${buffer}% buffer, then stop. You are never billed for going over, and saved data stays.` },
] as const;

/**
 * What counts. A light section with the three questions a buyer asks about the meter on the left;
 * the open one is full strength, the others dim. On the right a dark block carries on to the edge
 * of the screen and holds the answer as real screens: a run's steps, a failed step, the Billing
 * page's span meter. The questions step through once when the section comes into view; clicking
 * or hovering one holds it.
 */
export function PricingCounts() {
  const calm = useCalm();
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, margin: "-200px" });
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (calm || held || !seen || on >= QUESTIONS.length - 1) return;
    const t = setTimeout(() => setOn((i) => i + 1), 4200);
    return () => clearTimeout(t);
  }, [calm, held, seen, on]);

  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  return (
    <section ref={ref} id="what-counts" className="relative isolate scroll-mt-16 px-5 py-10 text-[#090909] md:px-10 md:py-14 lg:py-0" aria-labelledby="counts-title">
      <span
        aria-hidden="true"
        className="absolute inset-y-0 right-0 -z-10 hidden bg-[#090909] lg:block"
        style={{ left: "calc((100% - min(1280px, 100% - 80px)) / 2 + (min(1280px, 100% - 80px) - 48px) / 3 + 48px)" }}
      >
        <DarkField />
      </span>
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12">
          <ul className="grid content-start gap-2 lg:py-16">
            <li className="mb-6 md:mb-8">
              <h2 id="counts-title" className="font-pixel text-[clamp(2.4rem,3.4vw,3.5rem)] leading-[0.9] tracking-[-0.07em] text-balance">
                Only steps count.
                <span className="mt-1 block text-black/40">Nothing else.</span>
              </h2>
            </li>
            {QUESTIONS.map((x, i) => (
              <li key={x.tag}>
                <button
                  type="button"
                  onClick={() => pick(i)}
                  onMouseEnter={() => pick(i)}
                  aria-pressed={on === i}
                  className={`w-full border-r-2 py-3 pr-6 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-black/15 opacity-45 hover:opacity-75"}`}
                >
                  <span className={`inline-block px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] ${on === i ? "bg-[#090909] text-[#eceae3]" : "bg-black/10"}`}>{x.tag}</span>
                  <span className="mt-2 block text-[clamp(1.25rem,1.9vw,1.6rem)] leading-tight">{x.q}</span>
                  <span className={`grid transition-[grid-template-rows] duration-300 ${on === i ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                    <span className="overflow-hidden">
                      {/* All answers share one cell, so whichever is open takes the room of the longest. */}
                      <span className="mt-2 grid max-w-[42ch] text-[16px] leading-7 text-black/70">
                        {QUESTIONS.map((y) => (
                          <span key={y.tag} aria-hidden={y.tag !== x.tag} className={`[grid-area:1/1] ${y.tag === x.tag ? "" : "invisible"}`}>
                            {y.a}
                          </span>
                        ))}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
            <li className="pt-2">
              <Link href="/docs/plans-and-limits" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                Every limit, in the docs <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </li>
          </ul>

          <div className="relative flex items-center bg-[#090909] px-5 py-10 md:px-10 md:py-12 lg:bg-transparent lg:py-20 lg:pl-4 lg:pr-0">
            {/* Every answer sits in the same cell, so the block keeps the height of the tallest and nothing below moves. */}
            <div aria-live="polite" className="relative grid w-full">
              {VIEWS.map((v, i) => (
                <div key={i} aria-hidden={i !== on} className={`[grid-area:1/1] self-center transition-opacity duration-300 ${i === on ? "opacity-100" : "invisible opacity-0"}`}>
                  {v}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
