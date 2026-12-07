"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { motion, useInView } from "framer-motion";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL } from "../ui";
import { FAILED_STEP_BOX as B, RUN, TRACE } from "./data";
import { AlertsHead, Ground } from "./head";

// The lookup_order error group on the real tracing page, in percent of the picture.
const GROUP = { x: 20, y: 77.5, w: 78.6, h: 13 };
const STEPS = ["Ping", "Step", "Pattern"] as const;

/** Take 5: the ping opens the failed step, then the camera pulls back to the error group: every run that hit the same error. */
export function ZoomDrill() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (!seen || calm) return;
    const cycle = () => [setTimeout(() => setPhase(1), 1600), setTimeout(() => setPhase(2), 3600)];
    let t = cycle();
    const loop = setInterval(() => { setPhase(0); t = cycle(); }, 8000);
    return () => { clearInterval(loop); t.forEach(clearTimeout); };
  }, [seen, calm]);
  const p = calm ? 2 : phase;

  return (
    <Ground id="alerts-5-title">
      <AlertsHead id="alerts-5-title" title="The ping, the step, and every time it happened.">
        The alert opens the failed run on the broken step. On the tracing page, its error group shows every other run that hit the same error.
      </AlertsHead>
      <p className={`${AFTER_HEADLINE} flex flex-wrap items-baseline gap-x-6 font-pixel text-[clamp(3rem,8vw,7rem)] leading-[0.85] tracking-[-0.07em]`} aria-hidden="true">
        {STEPS.map((s, i) => (
          <motion.span key={s} initial={false} animate={{ opacity: i <= p ? 1 : 0.18 }} transition={{ duration: 0.4 }}>{s}{i < STEPS.length - 1 ? " →" : "."}</motion.span>
        ))}
      </p>
      <div ref={ref} className="mt-8 border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
        <div className="relative aspect-[2000/985] overflow-hidden">
          <motion.div className="absolute inset-0" initial={false} animate={{ opacity: p === 1 ? 1 : p === 0 ? 0.25 : 0 }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }}>
            <Image src={TRACE.src} alt="" width={TRACE.w} height={TRACE.h} sizes="(min-width: 1280px) 1180px, 100vw" className="block h-auto w-full" />
            <span aria-hidden="true" className="absolute outline-[3px] outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.55)]" style={{ left: `${B.x}%`, top: `${B.y}%`, width: `${B.w}%`, height: `${B.h}%` }} />
          </motion.div>
          <motion.div className="absolute inset-0" style={{ transformOrigin: `${GROUP.x + GROUP.w / 2}% ${GROUP.y + GROUP.h / 2}%` }} initial={false}
            animate={{ scale: p >= 2 ? 1 : 2.3, opacity: p >= 2 ? 1 : 0 }} transition={{ duration: calm ? 0 : 1.4, ease: EASE }}>
            <Image src="/images/product-screens/tracing-2.webp" alt="The tracing page with the lookup_order error group: 176 runs failed with the same ValidationError." width={2000} height={985} sizes="(min-width: 1280px) 1180px, 100vw" className="block h-auto w-full" />
            <span aria-hidden="true" className="absolute outline-[3px] outline-[#f4d44d]" style={{ left: `${GROUP.x}%`, top: `${GROUP.y}%`, width: `${GROUP.w}%`, height: `${GROUP.h}%` }} />
          </motion.div>
          <motion.div className="absolute left-5 top-5 max-w-sm border-2 border-[#090909] bg-[#eceae3] p-4 text-black shadow-[6px_6px_0_0_#090909]" initial={false}
            animate={{ opacity: p === 0 ? 1 : 0, y: p === 0 ? 0 : -16 }} transition={{ duration: 0.4, ease: EASE }}>
            <p className={`text-black/55 ${LABEL}`}>Slack · # support-ops · now</p>
            <p className="mt-2 text-[15px] font-semibold">Uncoil alert: RUN FAILED</p>
            <p className="mt-1 font-mono text-[12px] leading-5 text-black/70">{RUN.step} · {RUN.error}</p>
          </motion.div>
        </div>
        <p className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>{["The ping", "The run · the failed step", "Tracing · same error, 176 runs"][p]}</span><span>Example data</span></p>
      </div>
    </Ground>
  );
}
