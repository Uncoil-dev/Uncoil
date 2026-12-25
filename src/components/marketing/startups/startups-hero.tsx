"use client";

import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { EASE, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { APPLY_HREF, PROGRAMS } from "./startups-data";

const DEAL = PROGRAMS[0];
/** What you pay as a share of the list price, read from the two price labels. */
const share = (r: { list: string; pay: string }) => Number(r.pay.replace(/[^0-9.]/g, "")) / Number(r.list.replace(/[^0-9.]/g, ""));

/**
 * The top of the startups page, on the homepage's drafting sheet: the pixel headline with its
 * shadowed period, one sentence and two actions, beside the startup deal as one price card. Each
 * plan's bar starts at its list price and shrinks to what you pay, once, as the page opens.
 */
export function StartupsHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="st-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-12 px-5 pb-16 pt-16 md:px-10 md:pb-24 md:pt-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-16">
        <div>
          <motion.h1 {...fade(0.05)} id="st-title" className="max-w-[10ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Pay less while you build<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <motion.p {...fade(0.18)} className="mt-6 max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Uncoil is free for 50,000 spans a month. When you need Pro or Team, young startups, students and open-source projects pay half or nothing.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <a href={APPLY_HREF} className={`w-full sm:w-auto ${primary("cream")}`}>
              Apply by email <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <a href="/pricing" className={`w-full sm:w-auto ${secondary("cream")}`}>See plans</a>
          </motion.div>
        </div>

        <motion.figure
          initial={calm ? false : { opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, delay: 0.4, ease: EASE }}
          className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]"
          aria-labelledby="st-deal"
        >
          <div className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3]/15 px-5 py-3 md:px-7">
            <span className={`text-[#eceae3]/70 ${LABEL}`}>The startup deal</span>
            <span className={`text-[#eceae3]/50 ${LABEL}`}>{DEAL.note}</span>
          </div>
          <div className="px-5 pb-7 pt-6 md:px-7 md:pb-8">
            <p id="st-deal" className="font-pixel text-[clamp(2rem,3.6vw,3.25rem)] leading-[0.92] tracking-[-0.06em]">{DEAL.deal}</p>
            <p className="mt-3 text-[15px] leading-6 text-[#eceae3]/65">{DEAL.who}</p>
            <ul className="mt-7 space-y-6">
              {DEAL.rows.map((r, i) => (
                <li key={r.plan}>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className={LABEL}>{r.plan}</span>
                    <span className="flex items-baseline gap-3">
                      <span className="font-mono text-[13px] text-[#eceae3]/45">list {r.list}</span>
                      <span className="font-pixel text-[clamp(1.75rem,2.6vw,2.4rem)] leading-none tracking-[-0.05em]">{r.pay}</span>
                    </span>
                  </div>
                  {/* The list price as an empty bar, and what you pay as the yellow part of it. */}
                  <div aria-hidden="true" className="relative mt-3 h-3 border border-[#eceae3]/35">
                    <motion.span
                      className="absolute inset-y-0 left-0 bg-[#f4d44d]"
                      initial={calm ? false : { width: "100%" }}
                      animate={{ width: `${share(r) * 100}%` }}
                      transition={{ duration: 1.1, delay: 1 + i * 0.2, ease: EASE }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </motion.figure>
      </div>
    </section>
  );
}
