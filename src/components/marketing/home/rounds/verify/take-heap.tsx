"use client";

import { useRef, useState } from "react";
import { useMotionValue, useMotionValueEvent, useScroll, useTransform } from "framer-motion";
import { DissolveCanvas } from "../../dissolve-canvas";
import type { Pt } from "../../dissolve";
import { Eyebrow } from "../../eyebrow";
import { segment } from "../../math";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, BODY, H2, LABEL, SECTION, WRAP } from "../../ui";
import { DAILY, RELEASE, WEEK } from "./data";

// One dot per failed run: 4x4 pixels on a 5 pixel pitch, two dots side by side, stacked up from the floor.
const COL = 26;
const W = COL * 7;
const H = 40;
const heap = (days: readonly number[]): Pt[] =>
  days.flatMap((n, d) => Array.from({ length: n }, (_, i) => {
    const x0 = d * COL + 3 + (i % 2) * 5;
    const y0 = H - 5 - Math.floor(i / 2) * 5;
    return Array.from({ length: 16 }, (_, k) => ({ x: x0 + (k % 4), y: y0 + Math.floor(k / 4) }));
  }).flat());
const build = () => ({ from: heap(DAILY.slice(0, 7)), to: heap(DAILY.slice(7)) });
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Take 1: a heap of dots, one per failed run, for each day; scrolling past the release blows most of it away. */
export function VerifyHeap() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.8", "end 0.55"] });
  const scrolled = useTransform(scrollYProgress, (p) => segment(p, 0.15, 0.85));
  const done = useMotionValue(1);
  const [after, setAfter] = useState(false);
  useMotionValueEvent(scrolled, "change", (v) => setAfter(v > 0.5));
  const shown = calm || after;

  return (
    <>
      <section className={`text-[#090909] ${SECTION}`} aria-labelledby="verify-heap-title">
        <div className={WRAP}>
          <Eyebrow n="1" on="cream">Verify the fix</Eyebrow>
          <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] lg:items-end`}>
            <h2 id="verify-heap-title" className={H2}>Every dot is a run that failed. Ship the fix.</h2>
            <p className={`max-w-md text-black/75 ${BODY}`}>Paste the cause into your coding agent and release {RELEASE.after}. Uncoil counts the failed runs per day, so you see the pile shrink, not just hope it did.</p>
          </div>
          <div ref={ref} className="mt-10 md:mt-14">
            <p className={`flex justify-between border-b-2 border-[#090909] pb-2 ${LABEL}`}>
              <span>Failed runs per day · {shown ? `week after ${RELEASE.after}` : `week before, on ${RELEASE.before}`}</span>
              <span className="tabular-nums">{shown ? "9 in total" : "83 in total"}</span>
            </p>
            <div className="mt-4">
              <DissolveCanvas width={W} height={H} build={build} progress={calm ? done : scrolled} label={`Failed runs per day: ${DAILY.slice(0, 7).join(", ")} the week before ${RELEASE.after}, then ${DAILY.slice(7).join(", ")} the week after. Example data.`} />
            </div>
            <div className="mt-2 grid grid-cols-7 border-t-2 border-[#090909] pt-2">
              {DAY_NAMES.map((d, i) => (
                <span key={d} className={`text-black/60 ${LABEL}`}>{d} · <span className="tabular-nums text-black">{shown ? DAILY[7 + i] : DAILY[i]}</span></span>
              ))}
            </div>
            <dl className="mt-10 grid gap-6 sm:grid-cols-3">
              {WEEK.map((m) => (
                <div key={m.label}>
                  <dt className={`text-black/60 ${LABEL}`}>{m.label}</dt>
                  <dd className="mt-2 font-pixel text-[clamp(2rem,3.6vw,3.4rem)] leading-none tracking-[-0.05em] tabular-nums">{shown ? m.after : m.before}</dd>
                </div>
              ))}
            </dl>
            <p className={`mt-6 text-black/55 ${LABEL}`}>Example data · same numbers as the Comparisons page</p>
          </div>
        </div>
      </section>
    </>
  );
}
