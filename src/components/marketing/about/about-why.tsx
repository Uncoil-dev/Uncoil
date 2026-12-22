"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { HoldRoom } from "@/components/marketing/home/hold-room";
import { LOG } from "./about-data";

const COLS = 24;
const ROWS = 14;
/** Each square's own delay and colour, fixed so the dissolve looks the same on every visit. */
const CELLS = Array.from({ length: COLS * ROWS }, (_, i) => {
  const r = ((i * 7919 + 104729) % 997) / 997;
  return { delay: Math.round(r * 420), yellow: (i * 31) % 29 === 0 };
});

type View = "log" | "step";
/** How long the squares take to cover the frame before the view underneath changes. */
const COVER_MS = 620;

/** The plain log of the run: every line reads like the one before it. */
function LogView() {
  return (
    <div className="flex h-full flex-col bg-[#0c0c0b] p-5 font-mono text-[12px] leading-6 text-[#eceae3]/80 md:px-7 md:text-[13px]">
      <p className={`text-[#eceae3]/50 ${LABEL}`}>agent.log · example data</p>
      <ol className="mt-3 space-y-0.5">
        {LOG.map(([at, who, what]) => (
          <li key={at} className="grid grid-cols-[auto_1fr] gap-x-4 sm:grid-cols-[auto_9rem_1fr]">
            <span className="text-[#eceae3]/40">{at}</span>
            <span className="max-sm:hidden">{who}</span>
            <span><span className="sm:hidden">{who} </span>{what}</span>
          </li>
        ))}
      </ol>
      <p className="mt-auto pt-3 text-[#eceae3]/50">Six lines, no error at the end. The run looks fine.</p>
    </div>
  );
}

/** The same run in Uncoil: the failed step marked and opened. */
function StepView() {
  const alt = "The same run in Uncoil: the run is marked FAILED, the lookup_order step is red with a ValidationError, and the step panel shows the error and the input it got.";
  return (
    <>
      <Shot className="hidden h-full sm:block" src="/images/product-screens/trace-2.webp" w={2000} h={958} crop={{ x: 0, y: 120, w: 2000, h: 800 }} mark={{ x: 4, y: 630, w: 1064, h: 80 }} alt={alt} />
      <Shot className="h-full sm:hidden" src="/images/product-screens/trace-2.webp" w={2000} h={958} crop={{ x: 0, y: 130, w: 1070, h: 660 }} mark={{ x: 4, y: 630, w: 1060, h: 80 }} alt={alt} />
    </>
  );
}

/**
 * Why Uncoil exists, as one before and after. The plain log of a run that failed quietly breaks up
 * into pixels once, as it scrolls into view, and comes back together as the same run in Uncoil
 * with the broken step marked. Two buttons flip between them, for anyone who wants the log back.
 */
export function AboutWhy() {
  const calm = useCalm();
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const [shown, setShown] = useState<View>("log");
  // The view the squares are covering for; null when the frame is clear.
  const [going, setGoing] = useState<View | null>(null);

  useEffect(() => {
    if (!going) return;
    const t = window.setTimeout(() => {
      setShown(going);
      setGoing(null);
    }, COVER_MS);
    return () => window.clearTimeout(t);
  }, [going]);

  // Once, the first time the frame is in view: the log turns into the step.
  useEffect(() => {
    if (!seen) return;
    const t = window.setTimeout(() => (calm ? setShown("step") : setGoing("step")), 900);
    return () => window.clearTimeout(t);
  }, [seen, calm]);

  const pick = (v: View) => {
    if (v === shown || going) return;
    if (calm) setShown(v);
    else setGoing(v);
  };

  return (
    <section aria-labelledby="about-why" className={`relative text-[#090909] ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-14`}>
        <div>
          <h2 id="about-why" className={H2}>Agents fail quietly.</h2>
          <p className={`mt-8 max-w-xl text-black/75 ${BODY}`}>
            A run ends, the log looks fine, and the step that actually went wrong is a few lines up with nothing pointing at it. I wanted every step in front of me, so I built something that shows them.
          </p>
          <div className="mt-8 flex w-fit border-2 border-[#090909]" role="group" aria-label="Show the run as">
            {(["log", "step"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={shown === v}
                onClick={() => pick(v)}
                className={`min-h-11 px-4 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${shown === v ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"}`}
              >
                {v === "log" ? "The log" : "The step in Uncoil"}
              </button>
            ))}
          </div>
        </div>

        <figure ref={ref}>
          <div className="relative aspect-[1070/660] overflow-hidden border-2 border-[#090909] bg-[#0c0c0b] shadow-[10px_10px_0_0_#090909] sm:aspect-[2000/800]">
            <div aria-live="polite" className="absolute inset-0">{shown === "log" ? <LogView /> : <StepView />}</div>
            {/* The dissolve: squares fill in over the log at their own moments, then clear off the picture the same way. */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, gridTemplateRows: `repeat(${ROWS}, 1fr)` }}>
              {CELLS.map((c, i) => (
                <span key={i} className={`-m-px ${c.yellow ? "bg-[#f4d44d]" : "bg-[#090909]"}`} style={{ opacity: going ? 1 : 0, transitionProperty: "opacity", transitionDuration: "0ms", transitionDelay: `${c.delay}ms` }} />
              ))}
            </div>
          </div>
          <figcaption className={`mt-5 text-black/55 ${LABEL}`}>
            <HoldRoom as="span" on={shown === "log" ? 0 : 1} items={["What the log said · example data", "What Uncoil shows · the same run in the demo project"]} />
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
