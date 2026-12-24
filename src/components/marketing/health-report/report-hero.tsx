"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { BuyButton } from "@/components/health-report/buy-button";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { EASE, LABEL, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { HEALTH_REPORT_PRICE_USD } from "@/lib/health-report";

const TERMS = ["Paid once, no subscription", "No account needed", "Opens seconds after you upload"] as const;

/**
 * The top of the health report page, on the homepage's drafting sheet: the pixel headline with
 * its shadowed period and the two actions on the left, the one price on the right, and the real
 * sample report under both on a dark panel with a yellow hard shadow. The picture links to the
 * full sample.
 */
export function ReportHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="hr-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-10 px-5 pt-16 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-16">
        <div>
          <motion.h1 {...fade(0.05)} id="hr-title" className="max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Find out what to fix first<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <motion.p {...fade(0.18)} className="mt-6 max-w-[36rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Send a week of your agent&apos;s runs. Get back one page with what it costs, where it breaks and which steps are slow, and what to fix first, with the savings where we can work them out.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-start">
            <BuyButton on="cream" label={`Get my report · $${HEALTH_REPORT_PRICE_USD}`} />
            <Link href="/health-report/sample" className={`w-full sm:w-auto ${secondary("cream")}`}>See a sample report</Link>
          </motion.div>
        </div>

        {/* The one price, as a ruled column beside the headline. */}
        <motion.dl {...fade(0.36)} className="border-l-2 border-[#090909] pl-6 lg:mb-2 lg:w-[19rem]">
          <dt className="sr-only">Price</dt>
          <dd className="flex items-baseline gap-3">
            <span className="font-pixel text-[clamp(2.75rem,6vw,5.5rem)] leading-none tracking-[-0.07em]">${HEALTH_REPORT_PRICE_USD}</span>
            <span className={LABEL}>once</span>
          </dd>
          <dt className="sr-only">Terms</dt>
          {TERMS.map((t) => (
            <dd key={t} className="mt-3 flex items-center gap-3 border-t border-[#090909]/20 pt-3 text-[15px]">
              <span aria-hidden="true" className="size-2 shrink-0 bg-[#090909]" />
              {t}
            </dd>
          ))}
        </motion.dl>
      </div>

      <motion.div
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-14 w-full max-w-[1360px] px-5 pb-16 md:px-10 md:pb-20"
      >
        <Link
          href="/health-report/sample"
          className="group block border-2 border-[#090909] bg-[#090909] p-2 shadow-[10px_10px_0_0_#f4d44d] transition-shadow duration-300 hover:shadow-[14px_14px_0_0_#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] md:p-3 md:shadow-[14px_14px_0_0_#f4d44d]"
        >
          <span className={`flex items-center justify-between gap-4 px-2 pb-2 text-[#eceae3]/70 md:px-3 md:pb-3 ${LABEL}`}>
            <span>The sample report</span>
            <span className="text-[#eceae3] underline-offset-4 group-hover:underline">Open it in full →</span>
          </span>
          <span className="relative block aspect-[2000/1000] overflow-hidden md:aspect-[2000/880]">
            <Image
              src="/images/product-screens/health-report-sample.webp"
              alt="The sample health report: 360 runs, a 4.2% failure rate and $111 of spend in 7 days, then the first fix, 19 runs that call the same tool six or more times."
              width={2000}
              height={1834}
              sizes="(min-width: 1360px) 1280px, 100vw"
              className="absolute inset-x-0 top-0 block h-auto w-full -translate-y-[31%]"
            />
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#090909] to-transparent" />
          </span>
        </Link>
      </motion.div>
    </section>
  );
}
