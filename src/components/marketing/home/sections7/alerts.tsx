"use client";

import { useState } from "react";
import { Fig, Frame, Mark, Section, kitSprite } from "./base";
import { firedHours } from "./logic";

/** Failed runs in each of the last 24 hours of an example project: a quiet day with one bad evening. */
const HOURS = [1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 4, 3, 2, 3, 2, 9, 12, 4, 3, 2, 1, 2, 1, 1] as const;
const MAX = 14;
const PLOT = 176;

/** Alerts, shown by tuning one rule against a day of example failures: bright bars are the hours that would have pinged you. */
export function AlertsSection() {
  const [limit, setLimit] = useState(5);
  const fired = firedHours(HOURS, limit);
  return (
    <Section
      id="alerts" on="cream" layout="split" art={kitSprite("alerts")}
      title={<>Set a rule that <Mark>fits.</Mark></>}
      text="On Pro, a rule watches failed runs, spend or slow runs and writes to you by email, Slack or Discord. Too tight and it nags. Too loose and a customer tells you first."
      href="/product/reports"
      link="What alerts can watch"
    >
      <Frame title={`Alert · failed runs > ${limit} / hour`} meta={fired === 0 ? "Would not fire" : `Would fire ${fired}×`}>
        <div className="relative" style={{ height: PLOT }}>
          <div className="absolute inset-0 flex items-end gap-[3px]" role="img" aria-label={`Failed runs per hour for the last 24 hours. ${fired} hours are above ${limit}.`}>
            {HOURS.map((h, i) => <span key={i} className={`flex-1 ${h > limit ? "bg-[#eceae3]" : "bg-[#eceae3]/30"}`} style={{ height: Math.max(3, (h / MAX) * PLOT) }} />)}
          </div>
          <span className="pointer-events-none absolute inset-x-0 h-[3px] bg-[#eceae3] transition-[bottom] duration-150" style={{ bottom: (limit / MAX) * PLOT - 1 }} aria-hidden="true" />
        </div>
        <div className="mt-2 flex justify-between font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/65"><span>24 h ago</span><span>Now</span></div>
        <label className="mt-5 block font-sans text-[15px]">
          Failed runs per hour before it writes to you: <strong>{limit}</strong>
          <input type="range" min={1} max={13} step={1} value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="mt-3 block h-6 w-full cursor-pointer accent-[#eceae3]" />
        </label>
      </Frame>
      <Fig>Bright bars are the hours that would send a message</Fig>
    </Section>
  );
}
