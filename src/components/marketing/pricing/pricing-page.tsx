"use client";

import { useState } from "react";
import { type BillingInterval } from "@/lib/billing-links";
import { getCopy, type Locale } from "@/lib/i18n";
import { PricingHero } from "./pricing-hero";
import { PricingProof } from "./pricing-proof";
import { PricingVersus } from "./pricing-versus";
import { PricingSetup } from "./pricing-setup";
import { PricingExit } from "./pricing-exit";
import { PricingData } from "./pricing-data";
import { PricingDetails } from "./pricing-details";
import { PricingQuestions } from "./pricing-questions";
import { PricingClosing } from "./pricing-closing";
import { DitherSeam } from "./dither-seam";

/**
 * The /pricing page, top to bottom: plans, the live demo, the bill elsewhere, setup, leaving, where data
 * lives, how far a plan goes, questions and a last word. Each section answers one question a buyer has before paying.
 */
export function PricingPage({ locale = "en", founding = false }: { locale?: Locale; founding?: boolean }) {
  const t = getCopy(locale).pricing;
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <PricingHero interval={interval} onInterval={setInterval} t={t} founding={founding} />
      <PricingProof />
      <DitherSeam from="ink" to="cream" shape="hills" />
      <PricingVersus />
      <DitherSeam from="cream" to="ink" shape="steps" />
      <PricingSetup />
      <PricingExit />
      <PricingData />
      <PricingDetails t={t} />
      <DitherSeam from="ink" to="cream" shape="slope" />
      <PricingQuestions t={t} founding={founding} />
      <PricingClosing founding={founding} />
    </div>
  );
}
