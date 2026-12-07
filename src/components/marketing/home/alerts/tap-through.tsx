"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { motion, useInView } from "framer-motion";
import { MousePointer2 } from "lucide-react";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL } from "../ui";
import { FAILED_STEP_BOX as B, RUN, TRACE } from "./data";
import { AlertsHead, Ground } from "./head";

const AT = { x: 18, y: 58 }; // where the button sits while the card is big, in percent of the stage

/** Take 1: a huge Slack alert lands on the dark trace; one tap opens a hole through it to the failed step. */
export function TapThrough() {
  const calm = useCalm();
  const stage = useRef<HTMLDivElement>(null);
  const seen = useInView(stage, { once: true, margin: "-160px" });
  const [phase, setPhase] = useState(0);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!seen || calm) return;
    const t = [setTimeout(() => setPhase(1), 1100), setTimeout(() => setPhase(2), 1500), setTimeout(() => setPhase(3), 2600)];
    return () => t.forEach(clearTimeout);
  }, [seen, calm, run]);
  const p = calm ? 3 : phase;

  return (
    <Ground id="alerts-1-title">
      <AlertsHead id="alerts-1-title" title="One tap from the ping to the broken step.">
        A failed run posts to Slack, Teams or Discord with a View trace button. It opens that run, on the step that failed.
      </AlertsHead>
      <div ref={stage} className={`${AFTER_HEADLINE} relative border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]`}>
        <motion.div className="relative overflow-hidden" initial={false} animate={{ clipPath: p >= 2 ? `circle(150% at ${AT.x}% ${AT.y}%)` : `circle(0% at ${AT.x}% ${AT.y}%)` }} transition={{ duration: calm ? 0 : 1, ease: EASE }}>
          <Image src={TRACE.src} alt="The failed run in the trace viewer, opened from the alert, with lookup_order in red." width={TRACE.w} height={TRACE.h} sizes="(min-width: 1280px) 1180px, 100vw" className="block h-auto w-full" />
          <motion.span aria-hidden="true" className="pointer-events-none absolute outline-[3px] outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.5)]"
            style={{ left: `${B.x}%`, top: `${B.y}%`, width: `${B.w}%`, height: `${B.h}%` }} initial={false} animate={{ opacity: p >= 3 ? 1 : 0 }} transition={{ duration: 0.4 }} />
          <motion.span aria-hidden="true" className="absolute h-[3px] origin-left bg-[#f4d44d]" style={{ left: `${B.x + B.w}%`, top: `${B.y + B.h / 2}%`, width: `${57 - B.x - B.w}%` }}
            initial={false} animate={{ scaleX: p >= 3 ? 1 : 0 }} transition={{ duration: 0.4, delay: p >= 3 ? 0.35 : 0, ease: EASE }} />
        </motion.div>
        {p < 2 && <p className={`absolute right-5 top-4 text-[#eceae3]/45 ${LABEL}`}>Your phone, 03:12</p>}
        <motion.div className="absolute z-10 w-[min(36rem,88%)] origin-top-left border-2 border-[#090909] bg-[#eceae3] p-5 text-black shadow-[8px_8px_0_0_#090909] md:p-7"
          initial={false} animate={p >= 3 ? { left: "57%", top: "52%", scale: 0.7 } : { left: "6%", top: "12%", scale: 1 }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }}>
          <p className={`flex justify-between text-black/55 ${LABEL}`}><span>Slack · # support-ops</span><span>now</span></p>
          <p className="mt-4 font-pixel text-[clamp(2rem,4.6vw,4rem)] leading-[0.9] tracking-[-0.06em]">{RUN.step} failed</p>
          <p className="mt-3 font-mono text-[13px] leading-5 text-black/70">{RUN.agent} · {RUN.error}: {RUN.detail}</p>
          <motion.span className={`mt-5 inline-flex min-h-11 items-center border-2 border-black bg-[#f4d44d] px-5 ${LABEL}`} animate={{ scale: p === 1 ? 0.9 : 1 }} transition={{ duration: 0.15 }}>View trace →</motion.span>
          <motion.span aria-hidden="true" className="absolute left-36 top-[78%]" initial={false} animate={{ opacity: p === 0 || p === 1 ? 1 : 0, x: p === 0 ? 60 : 0, y: p === 0 ? 40 : 0 }} transition={{ duration: 0.6, ease: EASE }}>
            <MousePointer2 className="size-8 fill-[#090909] stroke-[#eceae3]" />
          </motion.span>
        </motion.div>
        <p className={`flex justify-between border-t border-[#eceae3]/15 px-4 py-3 text-[#eceae3]/55 ${LABEL}`}>
          <button type="button" onClick={() => { setPhase(0); setRun((n) => n + 1); }} className="underline underline-offset-4 hover:text-[#eceae3]">Play again</button>
          <span>Example data</span>
        </p>
      </div>
    </Ground>
  );
}
