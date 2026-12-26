"use client";

import { useRef } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import type { BillingInterval } from "@/lib/billing-links";
import { ANNUAL_DISCOUNT, plans } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { PriceGrid } from "@/components/marketing/home/price";
import { useCalm } from "@/components/marketing/home/use-calm";
import { EASE, LABEL } from "@/components/marketing/home/ui";

type T = ReturnType<typeof getCopy>["pricing"];

const free = plans.find((p) => p.id === "free")!;

/** Monthly or annual. The chosen side is ink, so yellow stays on the one plan the page points at. */
function Toggle({ interval, onInterval, t }: { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: T }) {
  return (
    <div role="group" aria-label="Billing period" className={`flex w-fit border-2 border-[#090909] bg-[#eceae3] ${LABEL}`}>
      {(["monthly", "annual"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === interval}
          onClick={() => onInterval(value)}
          className={`min-h-11 px-4 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] ${value === interval ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"}`}
        >
          {value === "monthly" ? t.monthly : t.annual}
        </button>
      ))}
    </div>
  );
}

/** The ruler along the top edge and a hatched wedge on the right, as on the homepage hero but turned the other way. */
function Marks() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <svg className="absolute left-0 top-0 h-3 w-full" preserveAspectRatio="none">
        <defs>
          <pattern id="pricing-ruler" width="24" height="12" patternUnits="userSpaceOnUse">
            <path d="M0.5 0 V12 M12.5 0 V5" stroke="rgba(9,9,9,0.28)" />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill="url(#pricing-ruler)" />
      </svg>
      <span className="absolute inset-x-0 top-3 h-px bg-[#090909]/25" />
      <div className="absolute left-1/2 top-0 h-full w-full max-w-[1362px] -translate-x-1/2 border-x border-[#090909]/[0.09]" />
      <svg className="absolute left-[2%] top-24 w-[220px]" viewBox="0 0 100 60">
        <defs>
          <pattern id="pricing-hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="3" stroke="rgba(9,9,9,0.1)" strokeWidth="0.6" />
          </pattern>
        </defs>
        <path d="M0 0 H100 L0 60 Z" fill="url(#pricing-hatch)" />
        <path d="M100 0 L0 60" fill="none" stroke="rgba(9,9,9,0.2)" strokeWidth="0.4" />
      </svg>
    </div>
  );
}

/**
 * The top of the pricing page, drawn like the homepage hero: a pixel headline with the shadowed
 * period and one line on the drafting sheet, then the four plans as one framed grid where the
 * homepage puts its demo. The billing switch sits on the headline's baseline.
 */
export function PricingTop({ interval, onInterval, t, founding }: { interval: BillingInterval; onInterval: (v: BillingInterval) => void; t: T; founding: boolean }) {
  const calm = useCalm();
  const ref = useRef<HTMLUListElement>(null);
  const seen = useInView(ref, { once: true, margin: "-80px" });
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section id="plans" className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="pricing-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <Marks />
      <div className="relative mx-auto w-full max-w-[1360px] px-5 pb-16 pt-14 md:px-10 md:pb-20 md:pt-20">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <motion.h1 {...fade(0.05)} id="pricing-title" className="max-w-[14ch] font-pixel normal-case text-[clamp(3rem,6.4vw,6.25rem)] leading-[0.88] tracking-[-0.07em]">
              Start free. Pay as you grow<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
            </motion.h1>
            <motion.p {...fade(0.18)} className="mt-6 max-w-[36rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
              One span is one step your agent takes. Pick the plan that covers a month of them. You are never billed for going over.
            </motion.p>
          </div>
          <motion.div {...fade(0.28)} className="grid gap-3 lg:justify-items-end">
            <Toggle interval={interval} onInterval={onInterval} t={t} />
            <p className="text-[14px] text-black/60">Annual saves {Math.round(ANNUAL_DISCOUNT * 100)}% on every paid plan.</p>
          </motion.div>
        </div>
        <motion.div initial={calm ? false : { opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.4, ease: EASE }}>
          <PriceGrid on={calm || seen} interval={interval} className="mt-10 md:mt-12" listRef={ref} />
        </motion.div>
        <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3 text-[14px] text-black/70">
          <span>Free covers {free.spans} spans a month. No card. Prices are without VAT or sales tax.</span>
          {founding && (
            <span className="flex items-center gap-2">
              <span className="size-2 bg-[#090909]" aria-hidden="true" />
              Founding members: 40% off for life, first 20 teams. Code FOUNDING40.
            </span>
          )}
          <Link href="#compare" className="group ml-auto inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            Compare every plan <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
