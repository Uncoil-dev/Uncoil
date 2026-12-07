"use client";

import { useRef } from "react";
import { motion, useMotionValue, useScroll, useTransform } from "framer-motion";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { segment } from "../math";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, LABEL } from "../ui";
import { EPISODE } from "./data";
import { AlertsHead, Ground } from "./head";

const W = 340;
const H = 96;
const build = (family: string) => ({ from: textPoints("200 runs", W, H, family, 70), to: textPoints("2 pings", W, H, family, 70) });

// Slow runs during the episode (example data): a timestamp every few seconds, each over the 12 s limit.
const ROWS = Array.from({ length: 28 }, (_, i) => {
  const s = 4 + i * 97;
  const mm = 53 + Math.floor(s / 60);
  const time = `${11 + Math.floor(mm / 60)}:${String(mm % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return { time, secs: (12.1 + ((i * 37) % 21) / 10).toFixed(1) };
});

/** Take 2: a wall of slow runs scrolls past while "200 runs" dissolves into "2 pings". */
export function TwoPings() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.9", "center 0.5"] });
  const progress = useTransform(scrollYProgress, (p) => segment(p, 0.2, 0.9));
  const done = useMotionValue(1);

  return (
    <Ground id="alerts-2-title">
      <AlertsHead id="alerts-2-title" title="Two hundred slow runs. Two messages.">
        A rule pings once when it trips and once when it clears. Not once for every run in between.
      </AlertsHead>
      <div ref={ref} className={`${AFTER_HEADLINE} grid items-stretch gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]`}>
        <figure className="relative h-[30rem] overflow-hidden border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[12px_12px_0_0_#090909]">
          <p className={`relative z-10 flex justify-between border-b border-[#eceae3]/15 bg-[#090909] px-4 py-3 text-[#eceae3]/60 ${LABEL}`}><span>Runs over 12 s · support-agent</span><span>Example data</span></p>
          <motion.ul className="px-4 font-mono text-[13px] leading-8" animate={calm ? undefined : { y: ["0%", "-50%"] }} transition={{ duration: 14, ease: "linear", repeat: Infinity }}>
            {[...ROWS, ...ROWS].map((r, i) => (
              <li key={i} className="flex justify-between border-b border-[#eceae3]/10 text-[#eceae3]/70">
                <span>{r.time}</span><span>support-agent</span><span className="text-[#eceae3]">{r.secs} s</span>
              </li>
            ))}
          </motion.ul>
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#090909] to-transparent" />
        </figure>
        <div className="flex flex-col justify-between gap-8">
          <DissolveCanvas width={W} height={H} build={build} progress={calm ? done : progress} label="Two hundred slow runs become two messages." className="w-full" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="border-2 border-[#090909] bg-[#f4d44d] p-5 shadow-[6px_6px_0_0_#090909]">
              <p className={LABEL}>{EPISODE.fired} · Alert</p>
              <p className="mt-3 font-pixel text-3xl leading-none tracking-[-0.05em]">{EPISODE.rule}</p>
              <p className="mt-3 text-[15px] leading-6">{EPISODE.what}.</p>
            </div>
            <div className="border-2 border-[#090909] bg-[#090909] p-5 text-[#eceae3] shadow-[6px_6px_0_0_#090909]">
              <p className={`text-[#eceae3]/60 ${LABEL}`}>{EPISODE.resolved} · Back to normal</p>
              <p className="mt-3 font-pixel text-3xl leading-none tracking-[-0.05em]">{EPISODE.rule}</p>
              <p className="mt-3 text-[15px] leading-6 text-[#eceae3]/80">p95 under 12 s again.</p>
            </div>
          </div>
          <p className={`text-black/55 ${LABEL}`}>Snooze a rule or set quiet hours when you need the night off.</p>
        </div>
      </div>
    </Ground>
  );
}
