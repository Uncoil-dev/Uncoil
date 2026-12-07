"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { motion } from "framer-motion";
import { MousePointer2 } from "lucide-react";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL, SECTION, WRAP } from "../ui";
import { FAILED_STEP_BOX as B, RUN, TRACE } from "./data";
import { AlertsHead } from "./head";

/** Take 1: the Slack message a failed run sends, and the click on its button that lands on the failed step. */
export function ClickThrough() {
  const calm = useCalm();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setPhase((p) => (p + 1) % 3), 2200);
    return () => clearInterval(id);
  }, [calm]);
  const shown = calm ? 2 : phase;

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="alerts-1-title">
      <div className={WRAP}>
        <AlertsHead id="alerts-1-title" title="The ping opens the run that broke.">
          When a run fails, Slack or Teams gets a message with a View trace button. One click and you are on the failed step.
        </AlertsHead>
        <div className={`${AFTER_HEADLINE} grid items-center gap-10 lg:grid-cols-[24rem_auto_1fr]`}>
          <div className="relative border-2 border-[#090909] bg-[#090909] p-5 text-[#eceae3] shadow-[8px_8px_0_0_#090909]">
            <p className={`border-b border-[#eceae3]/20 pb-3 text-[#eceae3]/60 ${LABEL}`}># support-ops · now</p>
            <div className="mt-4 flex gap-3">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center bg-[#eceae3] font-pixel text-lg text-black">U</span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">Uncoil</p>
                <p className="mt-2 text-[15px] font-semibold">Uncoil alert: RUN FAILED</p>
                <p className="mt-1 font-mono text-[13px] leading-5 text-[#eceae3]/80">{RUN.agent} · {RUN.step} · {RUN.error}: {RUN.detail}</p>
                <motion.span className={`mt-4 inline-flex min-h-9 items-center bg-[#f4d44d] px-4 text-black ${LABEL}`}
                  animate={{ scale: shown === 1 ? 0.94 : 1 }} transition={{ duration: 0.2, ease: EASE }}>View trace</motion.span>
              </div>
            </div>
            <motion.span aria-hidden="true" className="absolute bottom-3 left-40 hidden text-[#eceae3] md:block"
              initial={false} animate={{ opacity: shown === 0 ? 0 : 1, x: shown === 0 ? 40 : 0, y: shown === 0 ? 30 : 0 }} transition={{ duration: 0.5, ease: EASE }}>
              <MousePointer2 className="size-6 fill-[#eceae3] stroke-black" />
            </motion.span>
            <p className={`absolute -bottom-8 left-0 text-black/55 ${LABEL}`}>What arrives in Slack</p>
          </div>
          <span aria-hidden="true" className={`hidden text-black/50 lg:block ${LABEL}`}>one click →</span>
          <figure className="border-2 border-[#090909] bg-[#090909] shadow-[8px_8px_0_0_#090909]">
            <div className="relative overflow-hidden">
              <Image src={TRACE.src} alt="The failed run in the trace viewer, with lookup_order in red and its error on the right." width={TRACE.w} height={TRACE.h} sizes="(min-width: 1280px) 760px, 100vw" className="block h-auto w-full" />
              <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[#090909]"
                initial={false} animate={{ opacity: shown === 2 ? 0 : 0.92 }} transition={{ duration: 0.5, ease: EASE }} />
              <motion.div aria-hidden="true" className="pointer-events-none absolute outline-2 outline-[#eceae3] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.55)]"
                style={{ left: `${B.x}%`, top: `${B.y}%`, width: `${B.w}%`, height: `${B.h}%` }}
                initial={false} animate={{ opacity: shown === 2 ? 1 : 0 }} transition={{ duration: 0.5, delay: shown === 2 ? 0.3 : 0, ease: EASE }} />
            </div>
            <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Where the button lands · the failed step</span><span>Example data</span></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
