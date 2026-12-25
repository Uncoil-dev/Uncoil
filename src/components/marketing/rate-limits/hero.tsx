"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { EASE, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

const USAGE = "/images/product-screens/usage-2.webp";

/**
 * The top of the page on the drafting sheet: the pixel headline with its shadowed period, one
 * sentence, two actions, and the real usage meter from the billing page, framed where a project
 * crosses its included spans, since that line is what this page is about.
 */
export function RateLimitsHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section aria-labelledby="limits-title" className="relative">
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-8 px-5 pt-16 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end">
        <motion.h1 {...fade(0.05)} id="limits-title" className="max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          Every limit, read from the code<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
        </motion.h1>
        <div className="lg:pb-2">
          <motion.p {...fade(0.18)} className="max-w-[32rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            What each plan lets a project send and ask for, and exactly what your agent gets back at the line. A test keeps this page in step with the code that enforces it.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Link href="#limits" className={`w-full sm:w-auto ${primary("cream")}`}>
              See the limits <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link href="/pricing" className={`w-full sm:w-auto ${secondary("cream")}`}>Compare plans</Link>
          </motion.div>
        </div>
      </div>
      <motion.figure
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-12 w-full max-w-[1360px] px-5 pb-16 md:mt-14 md:px-10 md:pb-20"
      >
        <div className="border-2 border-[#090909] bg-[#0c0c0b] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
          <div className="border-b-2 border-[#eceae3]/15 px-4 py-3">
            <span className={`text-[#eceae3]/70 ${LABEL}`}>Billing · spans this month, past the included amount</span>
          </div>
          <Shot
            className="hidden sm:block"
            src={USAGE}
            w={1840}
            h={598}
            crop={{ x: 0, y: 0, w: 1840, h: 598 }}
            mark={{ x: 1290, y: 210, w: 520, h: 140 }}
            alt="The usage meter on the billing page: 214,380 of 200,000 included spans on Pro, a hatched buffer, and new data stopping at 220,000."
          />
          <Shot
            className="sm:hidden"
            src={USAGE}
            w={1840}
            h={598}
            crop={{ x: 0, y: 30, w: 1000, h: 260 }}
            alt="The usage meter on the billing page: 214,380 of 200,000 included spans on Pro."
          />
        </div>
        <figcaption className={`mt-5 text-[#090909]/55 ${LABEL}`}>The usage meter every project sees on its billing page</figcaption>
      </motion.figure>
    </section>
  );
}
