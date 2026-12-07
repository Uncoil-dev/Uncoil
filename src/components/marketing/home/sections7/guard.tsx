"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { CAP, STEPS, guardStop } from "../new-sections/guard-run";
import { BODY, H2, LABEL } from "../ui";
import { useCalm } from "../use-calm";
import { CAP_SPRITE, Fig, Go, Ground, KILL_SPRITE, Pixel, boxClass, kitSprite } from "./base";

const STOP = guardStop(STEPS, CAP)!;
const CELLS = 40; // one cell is five cents of the $2.00 cap
const usd = (n: number) => `$${n.toFixed(2)}`;

const PARTS = [
  { sprite: CAP_SPRITE, title: "Cost cap", line: "A hard ceiling for one run. The step that would cross it never starts." },
  { sprite: kitSprite("loops"), title: "Loop stop", line: "Stops a run that repeats the same call and gets the same result." },
  { sprite: KILL_SPRITE, title: "Kill switch", line: "Stops one run, one agent or the whole project. It stays stopped." },
] as const;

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

/** The Spend Guard: a run's spend fills a row of cells, one per five cents, until the next call would cross the yellow cap line. */
export function GuardSection({ n = "01" }: { n?: string }) {
  const { ref, shown } = useRun(STEPS.length + 1);
  const done = STEPS.slice(0, Math.min(shown, STEPS.length));
  const spent = done.reduce((s, x) => s + x.cost, 0);
  const stopped = shown > STEPS.length;
  const lit = Math.round(spent / (CAP / CELLS));
  return (
    <Ground id="guard" on="ink" n={n} label="Spend Guard">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)] lg:gap-14">
        <div>
          <h2 id="guard-title" className={`max-w-[12ch] ${H2}`}>It stops before it overspends.</h2>
          <p className={`mt-6 max-w-[30rem] ${BODY}`}>Alerts tell you after the money is gone. The guard runs inside your own code and checks every step first. No proxy in the middle, and the model never gets a vote.</p>
          <ul className="mt-8 space-y-5">
            {PARTS.map((p) => (
              <li key={p.title} className="flex items-start gap-4">
                <Pixel rows={p.sprite} />
                <p className="min-w-0 text-base leading-6"><span className="block font-semibold">{p.title}</span>{p.line}</p>
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-[30rem] text-base leading-6">Cost caps and loop stops are in the SDK on every plan, Free included.</p>
          <Go href="/docs/spend-guard" on="ink">How the guard works</Go>
        </div>
        <div ref={ref}>
          <div className={`bg-[#090909] ${boxClass("ink", true)}`}>
            <p className={`flex justify-between border-b-2 border-[#eceae3] px-4 py-3 ${LABEL}`}>
              <span>Run planner_7f3a</span>
              <span className={stopped ? "text-[#f4d44d]" : ""}>{stopped ? "Stopped by the guard" : "Running"}</span>
            </p>
            <div className="p-4 md:p-5">
              <p className={`flex items-baseline justify-between ${LABEL}`}><span>Spent</span><span className="font-mono text-2xl tabular-nums normal-case tracking-normal">{usd(spent)}</span></p>
              <div className="relative mt-4" role="img" aria-label={`Spent ${usd(spent)} of a ${usd(CAP)} cap`}>
                <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${CELLS}, minmax(0, 1fr))` }} aria-hidden="true">
                  {Array.from({ length: CELLS }, (_, i) => (
                    <span key={i} className={`aspect-[1/1.6] ${i < lit ? "bg-[#eceae3]" : "bg-[#eceae3]/15"}`} />
                  ))}
                </div>
                <span className="absolute -inset-y-2 -right-[3px] w-[4px] bg-[#f4d44d]" aria-hidden="true" />
              </div>
              <p className={`mt-3 text-right text-[#f4d44d] ${LABEL}`}>Cap {usd(CAP)}</p>
              <ol aria-label="Steps of the run" className="mt-4 min-h-[11rem] divide-y divide-[#eceae3]/20 border-t border-[#eceae3]/20 font-mono text-[12px]">
                {done.slice(-5).map((s, i) => (
                  <li key={`${shown}-${i}`} className="flex justify-between py-2">
                    <span><span className="mr-3 inline-block w-8 text-[#eceae3]/55">{s.type}</span>{s.name}</span>
                    <span className="tabular-nums">{s.cost ? usd(s.cost) : "–"}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className={`min-h-[4.5rem] border-t-2 border-[#090909] bg-[#f4d44d] px-4 py-3 text-[#090909] transition-opacity duration-300 ${stopped ? "opacity-100" : "opacity-0"}`} aria-hidden={!stopped}>
              <p className="font-mono text-[13px] font-semibold">Step {STOP.step} never started.</p>
              <p className="mt-1 font-mono text-[12px]">{usd(STOP.spent)} spent + {usd(STOP.reserve)} for the next call is over the {usd(CAP)} cap.</p>
            </div>
          </div>
          <Fig n={1} on="ink">One run, each cell is five cents</Fig>
        </div>
      </div>
    </Ground>
  );
}
