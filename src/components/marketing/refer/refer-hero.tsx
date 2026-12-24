"use client";

import { motion } from "framer-motion";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { EASE } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { ReferralLinkBuilder } from "@/components/marketing/referral-link-builder";

/**
 * The top of the refer page, on the homepage's drafting sheet: the pixel headline with its
 * shadowed period and one sentence on the left, and the link maker itself as the picture.
 */
export function ReferHero({ handle, onHandle }: { handle: string; onHandle: (value: string) => void }) {
  const calm = useCalm();
  const rise = (d: number, y = 18) => ({ initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="refer-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-12 px-5 pb-20 pt-16 md:px-10 md:pb-28 md:pt-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:items-center lg:gap-16">
        <div>
          <motion.h1 {...rise(0.05)} id="refer-title" className="max-w-[10ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Know someone running agents<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">?</span>
          </motion.h1>
          <motion.p {...rise(0.18)} className="mt-8 max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Make a link with your name on it. When someone joins the newsletter through it, we can see who sent them.
          </motion.p>
        </div>
        <motion.div {...rise(0.35, 40)} id="refer-make" className="scroll-mt-24 lg:pr-4">
          <ReferralLinkBuilder handle={handle} onHandle={onHandle} />
        </motion.div>
      </div>
    </section>
  );
}
