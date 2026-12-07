"use client";

import { useRef } from "react";
import Image from "next/image";
import { motion, useInView } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, BODY, H2, LABEL, SECTION, WRAP } from "../../ui";
import { RELEASE, SHOTS, WEEK } from "./data";

const DIGITS = "0123456789";

/** One character of a rolling number: digits spin from the old value to the new one; other characters stay. */
function Wheel({ from, to, go, delay }: { from: string; to: string; go: boolean; delay: number }) {
  if (!DIGITS.includes(to) || !DIGITS.includes(from)) return <span>{go ? to : from}</span>;
  // Spin down through one full turn so even an unchanged digit moves.
  const a = Number(from);
  const b = Number(to);
  const steps = (a - b + 10) % 10 + 10;
  const strip = Array.from({ length: steps + 1 }, (_, i) => (a - i + 20) % 10);
  return (
    <span className="relative inline-block h-[0.95em] overflow-hidden align-bottom">
      <span className="invisible">{to}</span>
      <motion.span className="absolute left-0 top-0 flex flex-col" initial={false} animate={{ y: go ? `-${(steps / (steps + 1)) * 100}%` : "0%" }} transition={{ duration: 1.6, delay, ease: [0.23, 1, 0.32, 1] }}>
        {strip.map((d, i) => <span key={i} className="h-[0.95em] leading-[0.95em]">{d}</span>)}
      </motion.span>
    </span>
  );
}

/** Take 5: three huge numbers roll like a meter from the week before the fix to the week after. */
export function VerifyRoll() {
  const calm = useCalm();
  const ref = useRef<HTMLDListElement>(null);
  const seen = useInView(ref, { once: true, margin: "-200px" });
  const go = calm || seen;

  return (
    <>
      <section className={`text-[#090909] ${SECTION}`} aria-labelledby="verify-roll-title">
        <div className={WRAP}>
          <Eyebrow n="5" on="cream">Verify the fix</Eyebrow>
          <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end`}>
            <h2 id="verify-roll-title" className={H2}>Ship the fix. Watch the meters roll back.</h2>
            <p className={`max-w-md text-black/75 ${BODY}`}>Paste the cause into your coding agent, ship {RELEASE.after}, and the week after is measured against the week before.</p>
          </div>
          <dl ref={ref} className="mt-10 border-t-2 border-[#090909] md:mt-14">
            {WEEK.map((m, r) => (
              <div key={m.label} className="grid items-end gap-2 border-b-2 border-[#090909] py-4 md:grid-cols-[16rem_minmax(0,1fr)_auto] md:gap-8">
                <dt className={`${LABEL} md:pb-4`}><span className="block">{m.label}</span><span className="mt-1 block normal-case tracking-normal text-black/55">was {m.before}</span></dt>
                <dd className="font-pixel text-[clamp(3.5rem,10vw,9.5rem)] leading-[0.95] tracking-[-0.06em] tabular-nums" aria-label={`${m.label}: ${m.before} before, ${m.after} after`}>
                  <span aria-hidden="true">{[...m.after].map((ch, i) => <Wheel key={i} from={m.before[i] ?? ch} to={ch} go={go} delay={calm ? 0 : r * 0.25 + i * 0.06} />)}</span>
                </dd>
                <dd className={`${LABEL} md:pb-4 ${r === 0 ? "bg-[#f4d44d] px-2 py-1" : "text-black/60"}`}>{m.note}</dd>
              </div>
            ))}
          </dl>
          <figure className="mt-10 grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <figcaption className={`text-black/60 ${LABEL}`}>Read straight off the real Comparisons page · example data</figcaption>
            <div className="border-2 border-[#090909] bg-[#090909] shadow-[10px_10px_0_0_#090909]">
              <Image src={SHOTS.compare.src} alt={SHOTS.compare.alt} width={SHOTS.compare.w} height={SHOTS.compare.h} sizes="(min-width: 1280px) 740px, 100vw" className="block h-auto w-full" />
            </div>
          </figure>
        </div>
      </section>
    </>
  );
}
