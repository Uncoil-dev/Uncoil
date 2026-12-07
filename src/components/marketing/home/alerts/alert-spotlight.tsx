"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL } from "../ui";
import { AlertsHead, Ground } from "./head";

// Each stop frames one part of the real alerts page, in percent of the cropped picture.
const STOPS = [
  { title: "The rule", line: "Slow answers: the slowest 5% of runs take over 12 s, for 30 min.", box: { x: 1.2, y: 41.5, w: 97.4, h: 7.2 } },
  { title: "Who hears it", line: "It emails whoever is on call. Slack, Teams, Discord and webhooks work the same way.", box: { x: 66.4, y: 41.5, w: 20, h: 7.2 } },
  { title: "When it tripped", line: "Fired at 11:53, closed itself at 12:38. Two messages, nothing in between.", box: { x: 18, y: 86.2, w: 35, h: 7.2 } },
  { title: "What happened", line: "In plain words: p95 reached 14.2 s while a model was slow.", box: { x: 53.4, y: 86.2, w: 45.2, h: 7.2 } },
] as const;

/** Take 4: a spotlight walks the real alerts page, with each stop's name set huge beside it. */
export function AlertSpotlight() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STOPS.length), 3200);
    return () => clearInterval(id);
  }, [calm, held]);
  const s = STOPS[at];

  return (
    <Ground id="alerts-4-title">
      <AlertsHead id="alerts-4-title" title="Know what tripped before you open a laptop.">
        This is the real alerts page. Every alert says which rule, when, and what happened, in plain words.
      </AlertsHead>
      <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[22rem_1fr]`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
        <div className="flex flex-col">
          <p className={`text-black/55 ${LABEL}`}>{String(at + 1).padStart(2, "0")} / {String(STOPS.length).padStart(2, "0")}</p>
          <AnimatePresence mode="wait">
            <motion.div key={s.title} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.35, ease: EASE }}>
              <p className="mt-3 font-pixel text-[clamp(3rem,6vw,5.5rem)] leading-[0.86] tracking-[-0.07em]">{s.title}</p>
              <p className="mt-5 max-w-xs text-[17px] leading-7 text-black/75">{s.line}</p>
            </motion.div>
          </AnimatePresence>
          <div className="mt-auto flex gap-2 pt-8" role="group" aria-label="Stops">
            {STOPS.map((x, i) => (
              <button key={x.title} type="button" onClick={() => setAt(i)} aria-pressed={i === at} aria-label={x.title}
                className={`h-3 flex-1 border-2 border-[#090909] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === at ? "bg-[#090909]" : "bg-transparent hover:bg-black/20"}`} />
            ))}
          </div>
        </div>
        <figure className="self-start border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
          <div className="relative aspect-[2000/780] overflow-hidden">
            <Image src="/images/product-screens/alerts-2.webp" alt="The alerts page: four rules with what they watch and where they send, and recent alerts with when each fired, closed and what happened." width={2000} height={952} sizes="(min-width: 1280px) 900px, 100vw" className="block h-auto w-full" />
            <motion.div aria-hidden="true" className="pointer-events-none absolute outline-[3px] outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.68)]"
              initial={false} animate={{ left: `${s.box.x}%`, top: `${s.box.y}%`, width: `${s.box.w}%`, height: `${s.box.h}%` }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }} />
          </div>
          <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Alerts · support-agent</span><span>Example data</span></figcaption>
        </figure>
      </div>
    </Ground>
  );
}
