"use client";

import { useState } from "react";
import { BODY, H2, LABEL } from "../ui";
import { firedHours } from "./logic";
import { Fig, Go, Ground, Pixel, boxClass, kitSprite } from "./base";

/** Failed runs in each of the last 24 hours of an example project: a quiet day with one bad evening. */
const HOURS = [1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 4, 3, 2, 3, 2, 9, 12, 4, 3, 2, 1, 2, 1, 1] as const;
const MAX = 14;
const PLOT = 176;

/** Alerts, shown by tuning one rule against a day of example failures: bars over the yellow line are the hours that would have pinged you. */
export function AlertsSection({ n = "04" }: { n?: string }) {
  const [limit, setLimit] = useState(5);
  const fired = firedHours(HOURS, limit);
  return (
    <Ground id="alerts" on="cream" n={n} label="Alerts">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)] lg:gap-14">
        <div>
          <h2 id="alerts-title" className={`max-w-[11ch] ${H2}`}>Hear about it first.</h2>
          <p className={`mt-6 max-w-[30rem] ${BODY}`}>On Pro, a rule watches failed runs, spend or slow runs and writes to you by email, Slack or Discord. Set it too tight and it nags. Set it too loose and you learn from a customer.</p>
          <div className="mt-8 flex items-start gap-4">
            <Pixel rows={kitSprite("alerts")} ink />
            <p className="min-w-0 text-base leading-6"><span className="block font-semibold">Try a rule</span>Move the slider under the chart. The bars over the line are the hours that would have sent a message.</p>
          </div>
          <Go href="/product/reports" on="cream">What alerts can watch</Go>
        </div>
        <div>
          <div className={`bg-[#090909] text-[#eceae3] ${boxClass("cream", true)}`}>
            <p className={`flex justify-between border-b-2 border-[#eceae3] px-4 py-3 ${LABEL}`}>
              <span>Alert · failed runs &gt; {limit} / hour</span>
              <span className="text-[#f4d44d]">{fired === 0 ? "Would not have fired" : `Would have fired ${fired} ${fired === 1 ? "time" : "times"}`}</span>
            </p>
            <div className="p-4 md:p-5">
              <div className="relative" style={{ height: PLOT }}>
                <div className="absolute inset-0 flex items-end gap-[3px]" role="img" aria-label={`Failed runs per hour for the last 24 hours. ${fired} hours are above ${limit}.`}>
                  {HOURS.map((h, i) => (
                    <span key={i} className={`flex-1 ${h > limit ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} style={{ height: Math.max(3, (h / MAX) * PLOT) }} />
                  ))}
                </div>
                <span className="pointer-events-none absolute inset-x-0 h-[3px] bg-[#f4d44d] transition-[bottom] duration-150" style={{ bottom: (limit / MAX) * PLOT - 1 }} aria-hidden="true" />
                <span className={`pointer-events-none absolute right-0 bg-[#090909] pl-2 text-[#f4d44d] transition-[bottom] duration-150 ${LABEL}`} style={{ bottom: (limit / MAX) * PLOT + 6 }}>{limit} / hour</span>
              </div>
              <div className={`mt-2 flex justify-between text-[#eceae3]/60 ${LABEL}`}><span>24 h ago</span><span>Now</span></div>
              <label className="mt-5 block">
                <span className={LABEL}>Failed runs per hour before it writes to you</span>
                <input type="range" min={1} max={13} step={1} value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="mt-3 block h-6 w-full cursor-pointer accent-[#f4d44d]" />
              </label>
              <p className={`mt-4 flex gap-2 ${LABEL}`}>
                {["Email", "Slack", "Discord"].map((c) => <span key={c} className="border border-[#eceae3] px-2 py-1">{c}</span>)}
              </p>
            </div>
          </div>
          <Fig n={4} on="cream">The last 24 hours of one project</Fig>
        </div>
      </div>
    </Ground>
  );
}
