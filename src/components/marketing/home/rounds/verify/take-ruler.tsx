"use client";

import { motion } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, EASE, H2, LABEL, SECTION, WRAP } from "../../ui";
import { DAILY, DAYS, RELEASE, SHOTS, WEEK } from "./data";
import { Shot } from "./shot";

const MAX = Math.max(...DAILY);
const SHIP = DAILY.length / 2;

/** Take 3: failed runs per day across two weeks, with the release that carried the fix marked in yellow. */
export function VerifyRuler() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="verify-ruler-title">
      <div className={WRAP}>
        <Eyebrow n="3" on="cream">Verify the fix</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end lg:gap-14`}>
          <h2 id="verify-ruler-title" className={H2}>Ship the fix. Watch the line fall.</h2>
          <p className={`max-w-xl text-black/75 ${BODY}`}>Every run carries its release. Paste the cause into your coding agent, ship {RELEASE.after}, and the failures from that step stop at the day it went out.</p>
        </div>

        <figure className={`${AFTER_HEADLINE} border-2 border-[#090909] p-4 md:p-6`} aria-label={`Failed runs per day: about 12 a day before ${RELEASE.after}, 1 or 2 a day after. Example data.`}>
          <p className={`flex justify-between text-black/60 ${LABEL}`}><span>Failed runs per day</span><span>Example data</span></p>
          <div className="relative mt-4 grid h-56 items-end gap-2 md:h-64 md:gap-3" style={{ gridTemplateColumns: `repeat(${DAILY.length}, minmax(0, 1fr))` }}>
            {DAILY.map((n, i) => (
              <div key={DAYS[i]} className="flex h-full flex-col justify-end">
                <span className="mb-1 text-center font-mono text-[11px] tabular-nums text-black/60">{n}</span>
                <motion.span aria-hidden="true" className={`block origin-bottom ${i < SHIP ? "bg-[#090909]" : "bg-[#090909]/35"}`} style={{ height: `${(n / MAX) * 85}%` }}
                  initial={{ scaleY: 0 }} whileInView={{ scaleY: 1 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.6, ease: EASE, delay: i * 0.04 }} />
              </div>
            ))}
            <div aria-hidden="true" className="absolute inset-y-0 w-1 -translate-x-1/2 bg-[#f4d44d] outline-2 outline-[#090909]" style={{ left: `${(SHIP / DAILY.length) * 100}%` }} />
            <span className={`absolute top-0 border-2 border-[#090909] bg-[#f4d44d] px-2 py-1 text-black ${LABEL}`} style={{ left: `calc(${(SHIP / DAILY.length) * 100}% + 10px)` }}>{RELEASE.after} shipped</span>
          </div>
          <div className="mt-2 grid gap-2 border-t-2 border-[#090909] pt-2 md:gap-3" style={{ gridTemplateColumns: `repeat(${DAILY.length}, minmax(0, 1fr))` }}>
            {DAYS.map((d) => <span key={d} className="text-center font-mono text-[10px] text-black/55">{d}</span>)}
          </div>
        </figure>

        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
          <dl className="grid grid-cols-1 border-t-2 border-[#090909] self-start">
            {WEEK.map((m) => (
              <div key={m.label} className="flex items-baseline justify-between gap-4 border-b-2 border-[#090909] py-3">
                <dt className={`text-black/60 ${LABEL}`}>{m.label}</dt>
                <dd className="font-mono text-[15px] tabular-nums">{m.before} → {m.after}</dd>
              </div>
            ))}
          </dl>
          <div className="min-w-0">
            <Shot {...SHOTS.groups} title={`Error groups · after ${RELEASE.after}`} />
            <p className={`mt-4 text-black/55 ${LABEL}`}>The error group for that step, marked resolved</p>
          </div>
        </div>
      </div>
    </section>
  );
}
