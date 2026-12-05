"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { useCalm } from "@/components/marketing/home/use-calm";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";
import { MOVES, WEEK } from "./switch-data";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const pct = (day: number) => `${(day / WEEK) * 100}%`;

function Lane({ name, from, to, yellow, seen, children }: { name: string; from: number; to: number; yellow?: boolean; seen: boolean; children: string }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[130px_minmax(0,1fr)]">
      <p className={LABEL}>{name}</p>
      <div className="relative h-12 border-2 border-[#090909]/30">
        <div
          className={`absolute inset-y-0 flex items-center px-3 transition-[width] duration-[1400ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${yellow ? "bg-[#f4d44d] text-[#090909]" : "bg-[#090909] text-[#eceae3]"}`}
          style={{ left: pct(from), width: seen ? `${((to - from) / WEEK) * 100}%` : "0%" }}
        >
          <span className={`overflow-hidden whitespace-nowrap ${LABEL}`}>{children}</span>
        </div>
      </div>
    </div>
  );
}

/** The week as two lanes: both tools run, then the old one stops. The four moves sit under it. */
export function SwitchTimeline() {
  const ref = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const seen = calm || inView;
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="sw-week">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#090909]" aria-hidden="true" />How long it takes</p>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-8">
          <h2 id="sw-week" className={`max-w-3xl ${H2}`}>One week. Both tools on.</h2>
          <p className={`max-w-sm opacity-75 ${BODY}`}>Setup is an afternoon. The week is how long you watch the two side by side before you trust the new one.</p>
        </div>
        <div ref={ref} className="mt-12 border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[8px_8px_0_0_#090909] md:p-8">
          <div className="grid gap-4">
            <Lane name="Old tool" from={0} to={WEEK} seen={seen}>Still tracing</Lane>
            <Lane name="Uncoil" from={0} to={WEEK} yellow seen={seen}>Tracing from minute one</Lane>
          </div>
          <div className="mt-3 grid grid-cols-[84px_minmax(0,1fr)] gap-3 sm:grid-cols-[130px_minmax(0,1fr)]">
            <span />
            <div className={`relative h-5 ${LABEL}`} aria-hidden="true">
              <span className="absolute left-0">Day 0</span>
              <span className="absolute left-1/2 -translate-x-1/2 max-sm:hidden">Day 3</span>
              <span className="absolute right-0">Day 7 · old one off</span>
            </div>
          </div>
        </div>
        <ol className="mt-10 grid border-l-2 border-t-2 border-[#090909] md:grid-cols-2 lg:grid-cols-4">
          {MOVES.map((m, i) => (
            <li key={m.title} className={`border-b-2 border-r-2 border-[#090909] p-5 md:p-6 ${i === MOVES.length - 1 ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              <p className="flex items-baseline justify-between gap-3">
                <span className="font-pixel text-[2.5rem] leading-none tracking-[-0.06em]">{i + 1}</span>
                <span className={`opacity-60 ${LABEL}`}>{m.day === 0 ? "Day 0" : `Day ${m.day}`}</span>
              </p>
              <p className="mt-4 font-pixel text-2xl leading-none tracking-[-0.05em]">{m.title}</p>
              <p className="mt-3 text-[15px] leading-6 opacity-75">{m.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
