"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { MAIL } from "@/components/marketing/home/founder";
import { GRAIN } from "@/components/marketing/home/paper";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { EASE, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

/**
 * The top of the About page, on the homepage's drafting sheet: who builds Uncoil, in the pixel
 * headline, and what gets built, as the real Tracing page on a yellow hard shadow with the
 * builder's signed card pinned over its corner.
 */
export function AboutHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="about-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-12 px-5 pb-16 pt-16 md:px-10 md:pb-24 md:pt-24 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-center lg:gap-14">
        <div>
          <motion.h1 {...fade(0.05)} id="about-title" className="max-w-[11ch] font-pixel text-[clamp(3rem,6.4vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            One person builds Uncoil<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <motion.p {...fade(0.18)} className="mt-6 max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Uncoil is an observability and evaluation platform for AI agents, at uncoil.dev. It is for solo builders, agencies and startups that run agents in production and need to see why a run failed. I&apos;m Kristoffer, and I build all of it in the open: the product, the docs and the replies to your email.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("cream")}`}>
              Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <a href={`mailto:${MAIL}`} className={`w-full sm:w-auto ${secondary("cream")}`}>Email me</a>
          </motion.div>
        </div>

        <motion.figure initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={calm ? { duration: 0 } : { duration: 1.1, delay: 0.4, ease: EASE }} className="relative sm:pb-16">
          <div className="border-2 border-[#090909] bg-[#0c0c0b] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
            <p className={`border-b-2 border-[#eceae3]/15 px-4 py-3 text-[#eceae3]/70 ${LABEL}`}>What I build · Tracing, demo project</p>
            <Shot
              src="/images/product-screens/tracing-2.webp"
              w={2000}
              h={985}
              crop={{ x: 380, y: 90, w: 1620, h: 860 }}
              alt="Uncoil's Tracing page in the demo project: 31.8K traces, a 5.3% error rate, cost and tokens, a chart of runs over time, and error groups such as 176 lookup_order ValidationErrors."
            />
          </div>
          {/* The builder's card, pinned over the picture's corner: the person behind the product. */}
          <figcaption className="relative z-10 -mt-6 ml-4 w-[min(19rem,calc(100%-2rem))] border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[8px_8px_0_0_#090909] sm:absolute sm:bottom-0 sm:left-4 sm:mt-0 md:-left-8">
            <p className="font-pixel text-4xl leading-none tracking-[-0.06em]">Kristoffer</p>
            <p className="mt-2 text-[15px] leading-6 text-[#090909]/75">Builds and runs Uncoil. Reads every email.</p>
            <a href={`mailto:${MAIL}`} className={`mt-3 inline-flex min-h-11 items-center border-b border-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>{MAIL}</a>
          </figcaption>
        </motion.figure>
      </div>
    </section>
  );
}
