"use client";

import { useEffect, useRef, useState } from "react";
import { animate, motion, useInView, useMotionValue, useMotionValueEvent } from "framer-motion";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL } from "../ui";
import { EPISODE } from "./data";
import { AlertsHead, Ground } from "./head";

const N = 90;
const TOP = 16;
const LIMIT = 12;
// p95 latency over the afternoon (example data): calm, one slow hump while a model was slow, calm again.
const RAW = Array.from({ length: N }, (_, i) => {
  const t = i / (N - 1);
  return 7.8 * Math.exp(-((t - 0.48) ** 2) / 0.03) + Math.sin(i * 1.7) * 0.45 + Math.sin(i * 0.43) * 0.35;
});
// Scaled so the peak is the 14.2 s the demo project's alert reports.
const VALUES = RAW.map((v) => 6.4 + (v * (14.2 - 6.4)) / Math.max(...RAW));
const UP = VALUES.findIndex((v) => v > LIMIT);
const DOWN = UP + VALUES.slice(UP).findIndex((v) => v <= LIMIT);
const X = (i: number) => (i / (N - 1)) * 1000;
const Y = (v: number) => 400 - (v / TOP) * 400;
const PATH = VALUES.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" ");

/** Take 3: the slowest-answer line draws itself across the panel; a giant live number climbs, and the rule pings when it crosses. */
export function LiveLine() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const progress = useMotionValue(0);
  const [i, setI] = useState(0);
  useMotionValueEvent(progress, "change", (p) => setI(Math.round(p * (N - 1))));
  useEffect(() => {
    if (calm) { progress.set(1); return; }
    if (!seen) return;
    const a = animate(progress, 1, { duration: 6, ease: "linear" });
    return () => a.stop();
  }, [seen, calm, progress]);
  const at = Math.min(i, N - 1);
  const peak = Math.max(...VALUES.slice(0, at + 1));
  const shown = at >= N - 1 ? peak : VALUES[at];

  return (
    <Ground id="alerts-3-title">
      <AlertsHead id="alerts-3-title" title="It watches the line so you don't have to.">
        Set a limit on failed runs, spend or slow answers. When the line crosses it, you hear about it. When it comes back, you hear that too.
      </AlertsHead>
      <figure ref={ref} className={`${AFTER_HEADLINE} relative overflow-hidden border-2 border-[#090909] bg-[#090909] px-5 pb-5 pt-6 text-[#eceae3] shadow-[12px_12px_0_0_#090909] md:px-8`}>
        <div className="flex items-end justify-between gap-6">
          <p className="font-pixel text-[clamp(4.5rem,13vw,11.5rem)] leading-[0.8] tabular-nums tracking-[-0.07em]" aria-label={`Slowest answers peaked at ${peak.toFixed(1)} seconds`}>
            {shown.toFixed(1)}<span className="text-[0.4em]"> s</span>
          </p>
          <p className={`pb-2 text-right text-[#eceae3]/55 ${LABEL}`}>{at >= N - 1 ? "Peak · " : ""}Slowest answers (p95)<br />support-agent · 11:00 to 13:30</p>
        </div>
        <div className="relative mt-8 h-[19rem]">
          <svg viewBox="0 0 1000 400" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
            <line x1="0" x2="1000" y1={Y(LIMIT)} y2={Y(LIMIT)} stroke="#eceae3" strokeOpacity="0.45" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            <motion.path d={PATH} fill="none" stroke="#eceae3" strokeWidth="3" vectorEffect="non-scaling-stroke" style={{ pathLength: progress }} />
          </svg>
          <span className={`absolute right-0 -translate-y-full pb-1 text-[#eceae3]/60 ${LABEL}`} style={{ top: `${(Y(LIMIT) / 400) * 100}%` }}>Your limit · 12 s</span>
          {[
            { idx: UP, head: `${EPISODE.fired} · Ping`, body: "Slack # support-ops", hot: true, side: "right-0 items-end" },
            { idx: DOWN, head: `${EPISODE.resolved} · Back to normal`, body: "Slack # support-ops", hot: false, side: "left-0 items-start" },
          ].map((f) => (
            <span key={f.head} className="absolute size-0" style={{ left: `${X(f.idx) / 10}%`, top: `${(Y(LIMIT) / 400) * 100}%` }}>
            <motion.div className={`absolute bottom-0 flex flex-col ${f.side}`}
              initial={false} animate={{ opacity: at >= f.idx ? 1 : 0, y: at >= f.idx ? 0 : 12 }} transition={{ duration: 0.35, ease: EASE }}>
              <div className={`whitespace-nowrap border-2 px-3 py-2 ${f.hot ? "border-[#f4d44d] bg-[#f4d44d] text-black" : "border-[#eceae3] bg-[#090909]"}`}>
                <p className={LABEL}>{f.head}</p>
                <p className="mt-1 font-pixel text-xl leading-none tracking-[-0.04em]">{f.body}</p>
              </div>
              <span aria-hidden="true" className={`h-10 w-[3px] ${f.hot ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} />
            </motion.div>
            </span>
          ))}
        </div>
        <figcaption className={`mt-5 flex justify-between border-t border-[#eceae3]/15 pt-3 text-[#eceae3]/55 ${LABEL}`}><span>11:00</span><span>12:15 · example data</span><span>13:30</span></figcaption>
      </figure>
    </Ground>
  );
}
