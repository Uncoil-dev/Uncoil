"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { PaperGround } from "@/components/marketing/home/paper";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { EASE, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

const SETTINGS = "/images/product-screens/settings-2.webp";

/**
 * The top of the page on the drafting sheet: the pixel headline with its shadowed period, one
 * sentence, two actions, and the real project settings page with the region and how long data is
 * kept framed in yellow, the two terms most buyers ask about first.
 */
export function HowWeWorkHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <PaperGround marks="terms" rich>
      <section aria-labelledby="hww-title" className="relative">
        <div className="relative mx-auto grid w-full max-w-[1360px] gap-8 px-5 pt-16 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end">
          <motion.h1 {...fade(0.05)} id="hww-title" className="max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            How we work with customers<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <div className="lg:pb-2">
            <motion.p {...fade(0.18)} className="max-w-[32rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
              Terms you can read in a minute: what you pay, where your data goes, how you leave and what we will not do. Each line links to the page that shows it.
            </motion.p>
            <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
              <Link href="/pricing" className={`w-full sm:w-auto ${primary("cream")}`}>
                See pricing <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link href="/contact" className={`w-full sm:w-auto ${secondary("cream")}`}>Contact us</Link>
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
            <div className="flex items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 px-4 py-3 text-[#eceae3]">
              <span className={`text-[#eceae3]/70 ${LABEL}`}>Project settings · region and how long data is kept</span>
              <Link href={appHref("/demo/project/settings")} className={`hidden items-center gap-1.5 text-[#eceae3]/60 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] sm:inline-flex ${LABEL}`}>
                Open the live demo <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
            <Shot
              className="hidden sm:block"
              src={SETTINGS}
              w={2416}
              h={1040}
              crop={{ x: 0, y: 150, w: 2416, h: 600 }}
              mark={{ x: 34, y: 388, w: 2348, h: 128 }}
              alt="Project settings in the demo project: the region is EU and data is kept for 90 days, with the project's environments and members below."
            />
            <Shot
              className="sm:hidden"
              src={SETTINGS}
              w={2416}
              h={1040}
              crop={{ x: 0, y: 200, w: 1400, h: 600 }}
              mark={{ x: 34, y: 388, w: 1340, h: 128 }}
              alt="Project settings in the demo project: the region is EU and data is kept for 90 days."
            />
          </div>
          <figcaption className={`mt-5 text-[#090909]/55 ${LABEL}`}>The settings page in the demo project</figcaption>
        </motion.figure>
      </section>
    </PaperGround>
  );
}
