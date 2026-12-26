"use client";

import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { IDEAS_BOARD_URL } from "@/lib/community";
import { EASE, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { roadmapStages } from "@/components/marketing/company/roadmap-data";

/** How many shipped items the Now column lists before it points down the page. */
const NOW_SHOWN = 4;
const NAMES = ["Now", "Next", "Later"] as const;

/**
 * The top of the roadmap: the pixel headline with its shadowed period, one sentence, two actions,
 * and the whole list as three columns right under it. Next, the work in progress, is the one
 * highlighted column.
 */
export function RoadmapHero() {
  const calm = useCalm();
  const rise = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.8, delay: d, ease: EASE } });
  return (
    <section className="relative px-5 pb-16 pt-14 md:px-10 md:pb-20 md:pt-20" aria-labelledby="roadmap-title">
      <div className="mx-auto grid w-full max-w-[1280px] gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end">
        <motion.h1 {...rise(0.05)} id="roadmap-title" className="max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          What we build next<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
        </motion.h1>
        <div className="lg:pb-2">
          <motion.p {...rise(0.15)} className="max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            What works today, what is being built, and what comes after. Direction is public. A date appears only once the work is far enough along to be honest about it.
          </motion.p>
          <motion.div {...rise(0.25)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <a href={IDEAS_BOARD_URL} className={`w-full sm:w-auto ${primary("cream")}`}>
              <span>Request a feature</span>
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <Link href="/changelog" className={`w-full sm:w-auto ${secondary("cream")}`}>
              See what shipped
            </Link>
          </motion.div>
        </div>
      </div>

      <ol className="mx-auto mt-12 grid w-full max-w-[1280px] gap-5 md:mt-16 md:grid-cols-3 md:items-start md:gap-6">
        {roadmapStages.map((s, i) => {
          const hot = i === 1;
          const items = i === 0 ? s.items.slice(0, NOW_SHOWN) : s.items;
          return (
            <motion.li
              key={s.code}
              {...rise(0.35 + i * 0.12)}
              className={`flex flex-col border-2 border-[#090909] ${hot ? "bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]" : "bg-[#eceae3] shadow-[6px_6px_0_0_#090909]"}`}
            >
              <div className={`flex items-end justify-between gap-4 border-b-2 px-5 py-4 ${hot ? "border-[#eceae3]/20" : "border-[#090909]"}`}>
                <h2 className="font-pixel text-[clamp(2.2rem,3.4vw,3.25rem)] leading-[0.85] tracking-[-0.06em]">{NAMES[i]}</h2>
                <p className={`text-right ${LABEL} ${hot ? "text-[#f4d44d]" : "text-[#090909]/60"}`}>
                  {s.status} · {s.items.length}
                </p>
              </div>
              <p className={`px-5 pt-4 text-[15px] font-medium leading-6 ${hot ? "text-[#eceae3]" : ""}`}>{s.title}</p>
              <ul className="px-5 pb-5 pt-3">
                {items.map((item) => (
                  <li key={item} className={`flex gap-3 border-t py-2 text-[14px] leading-5 ${hot ? "border-[#eceae3]/15 text-[#eceae3]/80" : "border-[#090909]/15 text-[#090909]/75"}`}>
                    <span aria-hidden="true" className={`mt-1.5 size-1.5 shrink-0 ${hot ? "bg-[#f4d44d]" : "bg-[#090909]"}`} />
                    {item}
                  </li>
                ))}
                {i === 0 && (
                  <li className="border-t border-[#090909]/15 pt-3">
                    <a href="#shipped" className="inline-flex min-h-8 items-center gap-2 font-mono text-[12px] underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
                      {s.items.length - NOW_SHOWN} more below <ArrowDown className="size-3.5" aria-hidden="true" />
                    </a>
                  </li>
                )}
              </ul>
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
}
