"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, EASE, H2, LABEL, SECTION, WRAP } from "../../ui";
import { RELEASE, SHOTS } from "./data";

// Each stop frames one part of the real Comparisons page, in percent of the picture.
const STOPS = [
  { big: "Failures −90%", line: "7.0% of runs failed the week before. 0.7% the week after.", box: { x: 33.6, y: 9.3, w: 32.6, h: 50 } },
  { big: "Cost −23%", line: "$3.96 down to $3.07, or $0.00241 per run.", box: { x: 1.1, y: 9.3, w: 32.6, h: 50 } },
  { big: "Slow runs −35%", line: "The slowest 5% went from 4.80 s to 3.10 s.", box: { x: 1.1, y: 88.6, w: 97.8, h: 8.2 } },
] as const;

/** Take 3: a spotlight walks across the real Comparisons page while a huge line says what it found. */
export function VerifySpot() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STOPS.length), 3200);
    return () => clearInterval(id);
  }, [calm]);
  const s = STOPS[at];

  return (
    <>
      <section className={`text-[#090909] ${SECTION}`} aria-labelledby="verify-spot-title">
        <div className={WRAP}>
          <Eyebrow n="3" on="cream">Verify the fix</Eyebrow>
          <div className={`${AFTER_EYEBROW} grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end`}>
            <h2 id="verify-spot-title" className={H2}>The week after {RELEASE.after}, side by side.</h2>
            <div className="flex gap-2" role="group" aria-label="What Comparisons shows">
              {STOPS.map((x, i) => (
                <button key={x.big} type="button" aria-pressed={at === i} aria-label={x.big} onClick={() => setAt(i)}
                  className={`h-3 w-10 border-2 border-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${at === i ? "bg-[#090909]" : "bg-transparent"}`} />
              ))}
            </div>
          </div>
          <div className={`${AFTER_HEADLINE} relative`}>
            <div className="h-[clamp(3.2rem,8vw,7.5rem)] overflow-hidden" aria-live="polite">
              <AnimatePresence mode="wait" initial={false}>
                <motion.p key={s.big} className="font-pixel text-[clamp(3rem,8vw,7.5rem)] leading-[0.95] tracking-[-0.07em]" initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "-100%" }} transition={{ duration: 0.45, ease: EASE }}>{s.big}</motion.p>
              </AnimatePresence>
            </div>
            <p className="mt-3 h-7 text-lg text-black/75">{s.line}</p>
            <figure className="mt-6 border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
              <div className="relative overflow-hidden">
                <Image src={SHOTS.compare.src} alt={SHOTS.compare.alt} width={SHOTS.compare.w} height={SHOTS.compare.h} sizes="(min-width: 1280px) 1280px, 100vw" className="block h-auto w-full" />
                <motion.div aria-hidden="true" className="pointer-events-none absolute outline-4 outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.66)]"
                  initial={false} animate={{ left: `${s.box.x}%`, top: `${s.box.y}%`, width: `${s.box.w}%`, height: `${s.box.h}%` }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }} />
              </div>
              <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Comparisons · this week against last</span><span>Example data</span></figcaption>
            </figure>
          </div>
        </div>
      </section>
    </>
  );
}
