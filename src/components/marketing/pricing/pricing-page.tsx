"use client";

import { useState } from "react";
import { MotionConfig } from "framer-motion";
import { type BillingInterval } from "@/lib/billing-links";
import { getCopy, type Locale } from "@/lib/i18n";
import { GRID, GRID_RICH, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { PricingHero } from "./pricing-hero";
import { PricingCalc } from "./pricing-calc";
import { PricingVersus } from "./pricing-versus";
import { PricingDetails } from "./pricing-details";
import { PricingExit } from "./pricing-exit";
import { PricingQuestions } from "./pricing-questions";
import { PricingClosing } from "./pricing-closing";

const INK = { backgroundColor: "#090909" };

/**
 * The /pricing page, top to bottom, each section answering one question a buyer has before paying:
 * which plan is mine, what will my agent cost, is it cheaper than the others, what exactly is in
 * each plan, what if Uncoil disappears, anything else, and a last word from the builder. Dark
 * sections carry the pixel fade, light ones the drafting paper with their own marks, and the joins
 * between them differ: a dissolve, one continuous sheet, stairs and a melt.
 */
export function PricingPage({ locale = "en", founding = false }: { locale?: Locale; founding?: boolean }) {
  const t = getCopy(locale).pricing;
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <PricingHero interval={interval} onInterval={setInterval} t={t} founding={founding} />
        <SeamBand from={INK} to={GRID} kind="dissolve" seed={3} />
        <PaperGround marks="guard">
          <PricingCalc interval={interval} />
        </PaperGround>
        <PaperGround marks="alerts">
          <PricingVersus />
        </PaperGround>
        <SeamBand from={GRID} to={INK} kind="stairs" />
        <PricingDetails t={t} />
        <SeamBand from={INK} to={GRID} kind="melt" seed={4} />
        <PaperGround marks="stack">
          <PricingExit />
        </PaperGround>
        <PaperGround marks="errors">
          <PricingQuestions t={t} founding={founding} />
        </PaperGround>
        <PaperGround marks="facts" rich>
          <PricingClosing founding={founding} />
        </PaperGround>
        <SeamBand from={GRID_RICH} to={INK_GRID} kind="dissolve" seed={5} />
      </div>
    </MotionConfig>
  );
}
