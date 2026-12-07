"use client";

import { useRef } from "react";
import { useMotionValue, useScroll, useTransform } from "framer-motion";
import { DissolveCanvas, textPoints } from "../../dissolve-canvas";
import { Eyebrow } from "../../eyebrow";
import { segment } from "../../math";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, BODY, H2, LABEL, SECTION, WRAP } from "../../ui";
import { RELEASE, SHOTS, WEEK } from "./data";
import { Shot } from "./shot";

const W = 260;
const H = 84;
const build = (family: string) => ({ from: textPoints(WEEK[0].before, W, H, family, 74), to: textPoints(WEEK[0].after, W, H, family, 74) });

/** Take 2: the failure rate dissolves from the week before to the week after as it scrolls up. */
export function VerifyNumber() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "center 0.45"] });
  const scrolled = useTransform(scrollYProgress, (p) => segment(p, 0.2, 0.9));
  const done = useMotionValue(1);

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="verify-number-title">
      <div className={WRAP}>
        <Eyebrow n="2" on="cream">Verify the fix</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14`}>
          <div ref={ref} className="min-w-0">
            <h2 id="verify-number-title" className={H2}>Did the fix work? One number says.</h2>
            <p className={`mt-6 max-w-xl text-black/75 ${BODY}`}>Paste the cause into your coding agent and ship. Then open Comparisons: the week after {RELEASE.after} against the week before.</p>
            <p className={`mt-10 flex justify-between text-black/60 ${LABEL}`}><span>Failed runs</span><span>week before → after</span></p>
            <div className="mt-2 max-w-[440px]">
              <DissolveCanvas width={W} height={H} build={build} progress={calm ? done : scrolled} label={`Failed runs: ${WEEK[0].before} the week before the fix, ${WEEK[0].after} the week after, in this example.`} />
            </div>
            <dl className="mt-8 grid max-w-md grid-cols-2 border-t-2 border-[#090909]">
              {WEEK.slice(1).map((m) => (
                <div key={m.label} className="border-b-2 border-[#090909] py-3 pr-4 even:border-l-2 even:pl-4">
                  <dt className={`text-black/60 ${LABEL}`}>{m.label}</dt>
                  <dd className="mt-1 font-mono text-[15px] tabular-nums">{m.before} → {m.after}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="min-w-0 lg:pt-16">
            <Shot {...SHOTS.compare} lit title="Comparisons · week after vs before" />
            <p className={`mt-4 text-black/55 ${LABEL}`}>The Comparisons page · example data</p>
          </div>
        </div>
      </div>
    </section>
  );
}
