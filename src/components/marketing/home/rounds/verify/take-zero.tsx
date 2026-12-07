"use client";

import { useEffect, useRef, useState } from "react";
import { useInView, useMotionValue, useScroll, useTransform } from "framer-motion";
import { DissolveCanvas, textPoints } from "../../dissolve-canvas";
import { Eyebrow } from "../../eyebrow";
import { segment } from "../../math";
import { useCalm } from "../../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, H2, LABEL, SECTION, WRAP } from "../../ui";
import { PROMPT, RELEASE } from "./data";

const W = 220;
const H = 110;
const build = (family: string) => ({ from: textPoints("83", W, H, family, 120), to: textPoints("0", W, H, family, 120) });

function useTyped(text: string, start: boolean, calm: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || calm) return;
    const id = setInterval(() => setN((v) => (v >= text.length ? v : v + 5)), 16);
    return () => clearInterval(id);
  }, [start, calm, text]);
  return calm ? text : text.slice(0, n);
}

/** Take 2: the copied fix prompt types itself out while the error count, huge, dissolves from 83 to 0. */
export function VerifyZero() {
  const calm = useCalm();
  const card = useRef<HTMLDivElement>(null);
  const seen = useInView(card, { once: true, margin: "-120px" });
  const typed = useTyped(PROMPT, seen, calm);
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "center 0.4"] });
  const scrolled = useTransform(scrollYProgress, (p) => segment(p, 0.3, 0.95));
  const done = useMotionValue(1);

  return (
    <>
      <section className={`text-[#090909] ${SECTION}`} aria-labelledby="verify-zero-title">
        <div className={WRAP}>
          <Eyebrow n="2" on="cream">Verify the fix</Eyebrow>
          <h2 id="verify-zero-title" className={`${AFTER_EYEBROW} max-w-5xl ${H2}`}>Paste the cause in. Watch 83 become 0.</h2>
          <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-center lg:gap-14`}>
            <div ref={card} className="min-w-0 border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#090909]">
              <p className={`flex items-center justify-between border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}><span>Copy fix prompt · pasted into your coding agent</span><span className="text-[#eceae3]/60">Example</span></p>
              <pre aria-label={PROMPT} className="h-[25rem] overflow-hidden whitespace-pre-wrap break-words px-4 py-4 font-mono text-[12px] leading-[1.65] text-[#eceae3]/85">
                <span aria-hidden="true">{typed}<span className={typed.length < PROMPT.length ? "ml-0.5 inline-block h-3.5 w-2 translate-y-0.5 bg-[#f4d44d]" : "hidden"} /></span>
              </pre>
            </div>
            <div ref={ref} className="min-w-0">
              <p className={`flex justify-between text-black/60 ${LABEL}`}><span>lookup_order errors</span><span>{RELEASE.before} → {RELEASE.after}</span></p>
              <DissolveCanvas width={W} height={H} build={build} progress={calm ? done : scrolled} className="mt-2" label={`lookup_order errors: 83 the week before ${RELEASE.after}, 0 the week after, in this example.`} />
              <p className="mt-4 max-w-md text-[15px] leading-7 text-black/75">One button on the failed run copies the step, the error, its input and the stack trace. Ship the change, and the error group for that step closes.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
