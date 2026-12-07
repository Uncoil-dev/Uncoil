"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { animate, useInView, useMotionValue, useMotionValueEvent } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP } from "../../ui";
import { RELEASE, SHOTS } from "./data";

/** Take 4: the release is a yellow seam that sweeps across the real error groups, before on the left, after on the right. Drag it. */
export function VerifyWipe() {
  const calm = useCalm();
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true, margin: "-160px" });
  const x = useMotionValue(88);
  const [pos, setPos] = useState(88);
  const [held, setHeld] = useState(false);
  useMotionValueEvent(x, "change", (v) => setPos(v));
  useEffect(() => {
    if (calm || held || !seen) return;
    const run = animate(x, [88, 12, 50], { duration: 3.2, ease: [0.65, 0, 0.35, 1], times: [0, 0.65, 1], delay: 0.4 });
    return () => run.stop();
  }, [calm, held, seen, x]);
  const at = calm && !held ? 50 : pos;

  return (
    <>
      <section className={`text-[#090909] ${SECTION}`} aria-labelledby="verify-wipe-title">
        <div className={WRAP}>
          <Eyebrow n="4" on="cream">Verify the fix</Eyebrow>
          <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end`}>
            <h2 id="verify-wipe-title" className={H2}>Drag the release across the bug.</h2>
            <p className={`max-w-md text-black/75 ${BODY}`}>Left of the line is the week the bug ran on {RELEASE.before}. Right of it is after your coding agent&apos;s fix went out as {RELEASE.after}. Same page, same error group.</p>
          </div>
          <div ref={box} className={`${AFTER_HEADLINE} relative select-none border-2 border-[#090909] bg-[#0B0D10] shadow-[12px_12px_0_0_#090909]`}>
            <div className="relative">
              <Image src={SHOTS.groupsAfter.src} alt={SHOTS.groupsAfter.alt} width={SHOTS.groupsAfter.w} height={SHOTS.groupsAfter.h} sizes="(min-width: 1280px) 1280px, 100vw" className="block h-auto w-full" />
              <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>
                <Image src={SHOTS.groupsBefore.src} alt={SHOTS.groupsBefore.alt} width={SHOTS.groupsBefore.w} height={SHOTS.groupsBefore.h} sizes="(min-width: 1280px) 1280px, 100vw" className="block h-auto w-full" />
              </div>
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-1.5 -translate-x-1/2 bg-[#f4d44d]" style={{ left: `${at}%` }}>
                <span className={`absolute bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap border-2 border-[#090909] bg-[#f4d44d] px-3 py-2 text-black ${LABEL}`}>{RELEASE.after} shipped ⇆</span>
              </div>
              <input type="range" min={0} max={100} value={Math.round(at)} aria-label={`Move the release line: left shows ${RELEASE.before}, right shows ${RELEASE.after}`}
                onChange={(e) => { setHeld(true); x.stop(); setPos(Number(e.target.value)); }}
                className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
            </div>
          </div>
          <div className={`mt-4 flex justify-between ${LABEL}`}>
            <span className="text-black/60">← {RELEASE.before} · 83 errors, open</span>
            <span className="text-black/60">{RELEASE.after} · resolved →</span>
          </div>
          <p className={`mt-2 text-black/55 ${LABEL}`}>The real error groups panel · example data</p>
        </div>
      </section>
    </>
  );
}
