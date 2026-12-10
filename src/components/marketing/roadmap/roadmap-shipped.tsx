"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { motion, useInView } from "framer-motion";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { EASE, LABEL, primary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { roadmapShipped, roadmapStages } from "@/components/marketing/company/roadmap-data";

/**
 * What came off the list? A full-width dark band with one line across it: a stop for each area,
 * and under each stop the things in it that have shipped. The stops light up one after another
 * when the band comes into view, then hold. The changelog has every change with its date.
 */
export function RoadmapShipped() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.3 });
  const calm = useCalm();
  const play = seen || calm;
  const total = roadmapStages[0].items.length;
  return (
    <section id="shipped" className="relative scroll-mt-16 bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="shipped-title">
      <DarkField />
      <div ref={ref} className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="shipped-title" className="font-pixel text-[clamp(2.4rem,4.6vw,4.5rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            {total} things came off the list<span className="text-[#f4d44d]">.</span>
          </h2>
          <div className="lg:pb-2">
            <p className="max-w-[38ch] text-base leading-7 text-[#eceae3]/75 md:text-lg md:leading-8">All of it works in Uncoil today. The changelog has every change, with its date.</p>
          </div>
        </div>

        <ol className="relative mt-12 grid gap-10 md:mt-16 md:grid-cols-2 lg:grid-cols-4 lg:gap-8">
          {/* The line the stops sit on, drawn across once. */}
          <motion.span
            aria-hidden="true"
            className="absolute left-0 right-0 top-[11px] hidden h-0.5 origin-left bg-[#eceae3]/30 lg:block"
            initial={{ scaleX: calm ? 1 : 0 }}
            animate={play ? { scaleX: 1 } : undefined}
            transition={{ duration: 1.2, ease: EASE }}
          />
          {roadmapShipped.map((a, i) => (
            <li key={a.area} className="relative">
              <span
                aria-hidden="true"
                className={`relative block size-6 border-2 border-[#eceae3] transition-colors duration-300 ${play ? (i === roadmapShipped.length - 1 ? "bg-[#f4d44d]" : "bg-[#eceae3]") : "bg-[#090909]"}`}
                style={{ transitionDelay: calm ? "0s" : `${0.3 + i * 0.3}s` }}
              />
              <h3 className="mt-5 font-pixel text-[clamp(1.6rem,2.2vw,2.1rem)] leading-[0.95] tracking-[-0.05em]">{a.area}</h3>
              <p className={`mt-2 text-[#eceae3]/50 ${LABEL}`}>{a.items.length} shipped</p>
              <ul className="mt-4 border-t border-[#eceae3]/20">
                {a.items.map((item) => (
                  <li key={item} className="flex gap-3 border-b border-[#eceae3]/12 py-2.5 text-[14px] leading-5 text-[#eceae3]/80">
                    <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 bg-[#eceae3]/60" />
                    {item}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>

        <div className="mt-12 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6">
          <Link href="/changelog" className={primary("ink")}>
            Read the changelog <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <Link href="/changelog/rss.xml" className="inline-flex min-h-11 items-center text-[15px] text-[#eceae3]/70 underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
            Follow it by RSS
          </Link>
        </div>
      </div>
    </section>
  );
}
