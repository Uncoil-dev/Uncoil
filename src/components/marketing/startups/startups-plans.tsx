"use client";

import { useState, type ReactNode } from "react";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { planAnswers } from "./startups-data";

const TRACING = "/images/product-screens/tracing-4.webp";
const ALERTS = "/images/product-screens/alerts-3.webp";
const ASK = "/images/product-screens/ask-cause-5.webp";
const TRACE = "/images/product-screens/trace-4.webp";

const FRONT = "relative -mb-8 ml-auto mt-[-4%] w-[78%] border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6";

/** Each answer as real screens, layered: the wide screen at the back, the part that answers in front, marked in yellow. */
const VIEWS: readonly ReactNode[] = [
  <div key="limits" className="relative">
    <Shot src={TRACING} w={2000} h={985} crop={{ x: 330, y: 0, w: 1670, h: 553 }} mark={{ x: 1547, y: 14, w: 219, h: 48 }} alt="The Tracing page set to show the last 90 days of runs." className="border-2 border-[#eceae3]/25" />
    <div className={FRONT}>
      <Shot src={TRACING} w={2000} h={985} crop={{ x: 350, y: 143, w: 900, h: 110 }} mark={{ x: 352, y: 145, w: 229, h: 106 }} alt="41.7K traces, a 6.1% error rate and the latency of each run." />
    </div>
  </div>,
  <div key="features" className="relative">
    <Shot src={ALERTS} w={2000} h={952} crop={{ x: 26, y: 108, w: 1948, h: 332 }} mark={{ x: 1430, y: 216, w: 220, h: 218 }} alt="Alert rules that send to Slack, email and a webhook." className="border-2 border-[#eceae3]/25" />
    <div className={FRONT}>
      <Shot src={ASK} w={2000} h={813} crop={{ x: 1072, y: 346, w: 928, h: 400 }} mark={{ x: 1090, y: 438, w: 890, h: 282 }} alt="Ask AI on a failed run: it names search_docs as the first step to fail." />
    </div>
  </div>,
  <div key="free" className="relative">
    <Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 0, w: 1070, h: 540 }} mark={{ x: 354, y: 72, w: 112, h: 40 }} alt="A run in the trace view with its total cost in the header." className="border-2 border-[#eceae3]/25" />
    <div className={FRONT}>
      <Shot src={TRACE} w={2000} h={958} crop={{ x: 40, y: 462, w: 520, h: 320 }} mark={{ x: 164, y: 722, w: 108, h: 40 }} alt="Two model calls with their cost: $0.00023 for claude-haiku-5-5 and $0.00970 for gpt-6.2-sol." />
    </div>
  </div>,
];

/**
 * Is it a cut-down plan? Three questions on the paper at the left, one open at a time; on the
 * right a dark block, carried out to the edge of the screen, shows the real screens that answer
 * it. Clicking, hovering or focusing a question opens it; nothing steps on by itself.
 */
export function StartupsPlans() {
  const answers = planAnswers();
  const [on, setOn] = useState(0);
  return (
    <section className="relative isolate px-5 py-12 text-[#090909] md:px-10 md:py-16 lg:py-0" aria-labelledby="st-plan">
      <span
        aria-hidden="true"
        className="absolute inset-y-0 right-0 -z-10 hidden bg-[#090909] lg:block"
        style={{ left: "calc((100% - min(1280px, 100% - 80px)) / 2 + (min(1280px, 100% - 80px) - 48px) / 3 + 48px)" }}
      >
        <DarkField />
      </span>
      <div className="mx-auto grid w-full max-w-[1280px] gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12">
        <div className="lg:py-16">
          <h2 id="st-plan" className="font-pixel text-[clamp(2.4rem,3.4vw,3.5rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            The full plan.
            <span className="mt-1 block text-black/40">Not a cut-down one.</span>
          </h2>
          <p className="mt-5 max-w-[36ch] text-[16px] leading-7 text-black/70">A discount changes the price, not the plan.</p>
          <ul className="mt-8 grid gap-2">
            {answers.map((x, i) => (
              <li key={x.tag}>
                <button
                  type="button"
                  onClick={() => setOn(i)}
                  onMouseEnter={() => setOn(i)}
                  onFocus={() => setOn(i)}
                  aria-pressed={on === i}
                  className={`w-full border-r-2 py-3 pr-6 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-black/15 opacity-45 hover:opacity-75"}`}
                >
                  <span className={`inline-block px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] ${on === i ? "bg-[#090909] text-[#f4d44d]" : "bg-black/10"}`}>{x.tag}</span>
                  <span className="mt-2 block text-[clamp(1.25rem,1.9vw,1.6rem)] leading-tight">{x.q}</span>
                  <span className={`grid transition-[grid-template-rows] duration-300 ${on === i ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                    <span className="overflow-hidden">
                      {/* Every answer shares one cell, so the open one takes the room of the longest and nothing below moves. */}
                      <span className="mt-2 grid max-w-[42ch] text-[16px] leading-7 text-black/70">
                        {answers.map((y) => (
                          <span key={y.tag} aria-hidden={y.tag !== x.tag} className={`[grid-area:1/1] ${y.tag === x.tag ? "" : "invisible"}`}>{y.a}</span>
                        ))}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative -mx-5 flex items-center bg-[#090909] px-5 pb-16 pt-10 md:-mx-10 md:px-10 lg:mx-0 lg:bg-transparent lg:py-16 lg:pl-4 lg:pr-0">
          <span aria-hidden="true" className="absolute inset-0 overflow-hidden lg:hidden"><DarkField /></span>
          <div aria-live="polite" className="relative grid w-full">
            {VIEWS.map((v, i) => (
              <div key={i} aria-hidden={i !== on} className={`[grid-area:1/1] self-center ${i === on ? "" : "invisible"}`}>{v}</div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
