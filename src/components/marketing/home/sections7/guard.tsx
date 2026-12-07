"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { CAP, STEPS, guardStop } from "../new-sections/guard-run";
import { useCalm } from "../use-calm";
import { Fig, Frame, Mark, Section, CAP_SPRITE } from "./base";

const STOP = guardStop(STEPS, CAP)!;
const CELLS = 40; // one cell is five cents of the $2.00 cap
const usd = (n: number) => `$${n.toFixed(2)}`;

/** Plays the run once when it scrolls into view; reduced motion shows the stopped run at once. */
function useRun(total: number) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.3 });
  const calm = useCalm();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (calm) {
      const t = window.setTimeout(() => setShown(total), 0);
      return () => window.clearTimeout(t);
    }
    const t = window.setInterval(() => setShown((n) => (n >= total ? n : n + 1)), 320);
    return () => window.clearInterval(t);
  }, [seen, calm, total]);
  return { ref, shown };
}

/** Spend Guard: a run's spend fills a row of cells, one per five cents, until the next call would cross the cap line. */
export function GuardSection() {
  const { ref, shown } = useRun(STEPS.length + 1);
  const done = STEPS.slice(0, Math.min(shown, STEPS.length));
  const spent = done.reduce((s, x) => s + x.cost, 0);
  const stopped = shown > STEPS.length;
  const lit = Math.round(spent / (CAP / CELLS));
  return (
    <Section
      id="guard" on="ink" layout="split" art={CAP_SPRITE}
      title={<>It stops before it <Mark>overspends.</Mark></>}
      text="A cost cap, a loop stop and a kill switch run inside your own code and check every step first. No proxy in the middle, and the model never gets a vote."
      href="/docs/spend-guard"
      link="How the Spend Guard works"
    >
      <div ref={ref}>
        <Frame title="Run planner_7f3a" meta={stopped ? "Stopped by the guard" : "Running"}>
          <p className="flex items-baseline justify-between font-mono text-[12px] uppercase tracking-[0.14em]"><span>Spent</span><span className="text-2xl normal-case tracking-normal tabular-nums">{usd(spent)}</span></p>
          <div className="relative mt-4" role="img" aria-label={`Spent ${usd(spent)} of a ${usd(CAP)} cap`}>
            <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${CELLS}, minmax(0, 1fr))` }} aria-hidden="true">
              {Array.from({ length: CELLS }, (_, i) => <span key={i} className={`aspect-[1/1.6] ${i < lit ? "bg-[#eceae3]" : "bg-[#eceae3]/15"}`} />)}
            </div>
            <span className="absolute -inset-y-2 -right-[3px] w-[4px] bg-[#eceae3]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-right font-mono text-[11px] uppercase tracking-[0.14em]">Cap {usd(CAP)}</p>
          <ol aria-label="Steps of the run" className="mt-3 min-h-[11rem] divide-y divide-[#eceae3]/20 border-t border-[#eceae3]/25 font-mono text-[12px]">
            {done.slice(-5).map((s, i) => (
              <li key={`${shown}-${i}`} className="flex justify-between py-2">
                <span><span className="mr-3 inline-block w-8 text-[#eceae3]/55">{s.type}</span>{s.name}</span>
                <span className="tabular-nums">{s.cost ? usd(s.cost) : "–"}</span>
              </li>
            ))}
          </ol>
          <p className={`mt-2 min-h-[3.25rem] bg-[#eceae3] px-3 py-2 font-mono text-[12px] leading-5 text-[#090909] transition-opacity duration-300 ${stopped ? "opacity-100" : "opacity-0"}`} aria-hidden={!stopped}>
            <strong>Step {STOP.step} never started.</strong><br />{usd(STOP.spent)} spent + {usd(STOP.reserve)} for the next call is over the {usd(CAP)} cap.
          </p>
        </Frame>
        <Fig>One run, each cell is five cents</Fig>
      </div>
    </Section>
  );
}
