"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Shot } from "./shot";
import { Band, DarkField } from "./dark-field";

/** The answer column's left edge (1280px container, 40px padding, 48px gap), where the dark side starts. */
const JOIN = "calc((100% - min(1280px, 100% - 80px)) / 2 + (min(1280px, 100% - 80px) - 48px) / 3 + 48px)";

const TRACE = "/images/product-screens/trace-2.webp";
const COSTS = "/images/product-screens/costs-2.webp";
const ALERTS = "/images/product-screens/alerts-2.webp";

/**
 * Each answer as real screens, layered: a wide screen at the back and the part that answers the
 * question in front of it, larger, marked in yellow.
 */
const VIEWS: readonly ReactNode[] = [
  <div key="run" className="relative">
    <Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 0, w: 1070, h: 800 }} mark={{ x: 366, y: 84, w: 112, h: 40 }} alt="A run in the trace view: its total cost in the header and the cost of each model call under its step." className="border-2 border-[#eceae3]/25" />
    <div className="absolute -bottom-8 -right-3 w-[68%] border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-right-8">
      <Shot src={TRACE} w={2000} h={958} crop={{ x: 40, y: 470, w: 520, h: 320 }} mark={{ x: 96, y: 512, w: 190, h: 40 }} alt="Two model calls with their cost: $0.00024 and $0.00307." />
    </div>
  </div>,
  <div key="agents" className="relative">
    <Shot src={COSTS} w={2000} h={1101} crop={{ x: 26, y: 110, w: 1948, h: 150 }} alt="The Costs page header: $78.97 total, $0.00659 per trace, $2.63 per day, 34.5M tokens, gpt-4.1 the biggest spender." className="border-2 border-[#eceae3]/25" />
    <div className="relative -mb-8 ml-auto mt-[-2%] w-[92%] border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6">
      <Shot src={COSTS} w={2000} h={1101} crop={{ x: 1014, y: 636, w: 960, h: 442 }} mark={{ x: 1020, y: 700, w: 948, h: 92 }} alt="Spend by agent: support-agent $45.97, order-status $11.19, onboarding-helper $1.26, refund-agent $20.55." />
    </div>
  </div>,
  <div key="guard" className="relative">
    <Shot src={ALERTS} w={2000} h={952} crop={{ x: 26, y: 160, w: 1540, h: 280 }} mark={{ x: 30, y: 382, w: 1532, h: 56 }} alt="Alert rules, including daily spend over $12 sent to a finance webhook." className="border-2 border-[#eceae3]/25" />
    <pre className="relative -mb-8 ml-auto mt-6 w-[78%] overflow-x-auto border-2 border-[#090909] bg-[#eceae3] p-5 font-mono text-[14px] leading-7 text-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6">{`traceAgent(run, {
  name: "support-agent",
  guard: "safe", // $5 a run, 100 steps
});`}</pre>
  </div>,
];

const QUESTIONS = [
  { tag: "Per run", q: "What did this run cost?", a: "Every model call is priced as it happens and added to its run, so a run's cost sits next to its steps." },
  { tag: "Per agent", q: "Which agent eats the bill?", a: "Split spend by agent, model or day, with what one run costs in each." },
  { tag: "Spend guard", q: "Can it stop a run that loops?", a: "One option turns on the guard: a run that passes its cap or repeats itself ends before it spends more. A spend rule tells you when a day costs too much." },
] as const;

/** Drafting dots on the dark block behind the window, fading toward the left. */
const DOTS = {
  backgroundImage: "radial-gradient(rgba(236,234,227,0.28) 1.2px, transparent 1.4px)",
  backgroundSize: "12px 12px",
  maskImage: "linear-gradient(90deg, transparent 0%, black 55%)",
} as const;

/**
 * Money. A light section with the three questions a buyer asks about cost on the left, each with
 * a small ink tag; the open one is full strength, the others dim. On the right a dark block with
 * a dot field holds one cream window that shows the answer, large and readable: one run's cost
 * line by line, spend by agent, or the guard ending a looping run. The questions step on by
 * themselves; clicking or hovering one holds it.
 */
export function Money() {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (calm || held) return;
    const t = setInterval(() => setOn((i) => (i + 1) % QUESTIONS.length), 4200);
    return () => clearInterval(t);
  }, [calm, held]);

  return (
    <section id="money" className="relative isolate z-20 scroll-mt-16 px-5 py-10 text-[#090909] md:px-10 md:py-14 lg:py-0" aria-labelledby="money-title">
      {/* On wide screens the dark section above carries on down the right side, behind the answer,
          out to the edge of the screen: the eye follows it from the 2 a.m. story straight into the
          answer, while the questions sit on the paper beside it. Its left edge lines up with the
          answer column (the same 1280px container, 40px padding and 48px gap as the grid below). */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 right-0 -z-10 hidden bg-[#090909] lg:block"
        style={{ left: JOIN }}
      >
        {/* The same pixel fade as the 2 a.m. section it continues; its bottom joins Works with your stack, which carries the band across the join. */}
        <DarkField edges="top" />
      </span>
      {/* Where this dark side runs into Works with your stack, one pixel band crosses the join:
          thickest on the join, thinning up into this section and down into the block below, so
          neither edge is flat. Clipped to the dark shape; drawn here, under the answer pictures. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -bottom-[132px] hidden h-[264px] overflow-hidden lg:block"
        style={{ clipPath: `polygon(${JOIN} 0, 100% 0, 100% 100%, max(40px, (100% - 1360px) / 2) 100%, max(40px, (100% - 1360px) / 2) 196px, ${JOIN} 196px)` }}
      >
        <Band at="mid" seed={7} rows={22} />
      </span>
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12" onMouseLeave={() => setHeld(false)}>
          <ul className="grid content-start gap-2 lg:py-14">
            <li className="mb-6 md:mb-8">
              <h2 id="money-title" className="font-pixel text-[clamp(2.4rem,3.4vw,3.5rem)] leading-[0.9] tracking-[-0.07em] text-balance">
                Know what it costs.
                <span className="mt-1 block text-black/40">Stop what loops.</span>
              </h2>
            </li>
            {QUESTIONS.map((x, i) => (
              <li key={x.tag}>
                <button
                  type="button"
                  onClick={() => {
                    setOn(i);
                    setHeld(true);
                  }}
                  onMouseEnter={() => {
                    setOn(i);
                    setHeld(true);
                  }}
                  aria-pressed={on === i}
                  className={`w-full border-r-2 py-3 pr-6 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-black/15 opacity-45 hover:opacity-75"}`}
                >
                  <span className={`inline-block px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] ${on === i ? "bg-[#090909] text-[#f4d44d]" : "bg-black/10"}`}>{x.tag}</span>
                  <span className="mt-2 block text-[clamp(1.25rem,1.9vw,1.6rem)] leading-tight">{x.q}</span>
                  {/* Only the open question shows its answer, so the list stays short. */}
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
            <li className="flex flex-wrap gap-x-6 pt-2">
              <Link href="/demo/project" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                Open the demo <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link href="/docs/spend-guard" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                How the guard works <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </li>
          </ul>

          <div className="relative flex items-center bg-[#090909] px-5 py-10 md:px-10 md:py-12 lg:bg-transparent lg:py-20 lg:pl-4 lg:pr-0">
            <span aria-hidden="true" className="absolute inset-0 lg:hidden" style={DOTS} />
            {/* Every answer sits in the same cell, only the open one shown, so the block keeps the
                height of the tallest and the page below never moves as the questions step on. */}
            <div aria-live="polite" className="relative grid w-full">
              {VIEWS.map((v, i) => (
                <div key={i} aria-hidden={i !== on} className={`[grid-area:1/1] self-center ${i === on ? "" : "invisible"}`}>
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
