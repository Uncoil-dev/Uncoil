"use client";

import { useState } from "react";
import { MotionConfig } from "framer-motion";
import { type BillingInterval } from "@/lib/billing-links";
import { getCopy, type Locale } from "@/lib/i18n";
import { pricingPageFaqEntries } from "@/lib/pricing-faq";
import { plans } from "@/lib/pricing-plans";
import { Faq } from "@/components/marketing/home/faq";
import { PAPER as HERO_PAPER } from "@/components/marketing/home/hero";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { PROOF_ICONS, ProofStrip, type Fact } from "@/components/marketing/home/rounds/proof-strip";
import { DASHES } from "@/components/marketing/home/rounds/broke-simple";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { PricingTop } from "./pricing-top";
import { PricingCounts } from "./pricing-counts";
import { PricingCalc } from "./pricing-calc";
import { PricingTable } from "./pricing-table";
import { PricingChecks } from "./pricing-checks";
import { PricingClosing } from "./pricing-closing";

const INK = "#090909";
const { CODE, COIN } = PROOF_ICONS;
const [free, pro, team] = plans;

const CALENDAR = ["............", ".##########.", ".#.y....y.#.", ".##########.", ".#........#.", ".#.yy.##..#.", ".#........#.", ".#.##.##..#.", ".#........#.", ".##########.", "............", "............"];
const PEOPLE = ["............", "...##...##..", "..#..#.#..#.", "..#..#.#..#.", "...##...##..", "..####.####.", ".#....#....#", ".#.yy.#.yy.#", ".#....#....#", "............", "............", "............"];

/** The four facts under the plans: the free plan is real, history, people and open code. */
const FACTS: readonly Fact[] = [
  { icon: COIN, big: "$0", text: `Free for ${free.spanLimit.toLocaleString("en-US")} spans a month. No card, no trial clock.`, href: "/docs/plans-and-limits" },
  { icon: CALENDAR, big: free.retention, text: `of history on Free. ${pro.name} and ${team.name} keep ${pro.retention}.`, href: "/docs/plans-and-limits" },
  { icon: PEOPLE, big: "No seats", text: `A flat price per plan. Room for ${free.members} on Free, ${team.members} on ${team.name}.`, href: "#compare" },
  { icon: CODE, big: "MIT", text: "The code is open and free to self-host, with no span, project or member limits.", href: "https://github.com/Uncoil-dev/Uncoil" },
];

/**
 * The /pricing page, built from the homepage's parts, top to bottom: the plans under the headline,
 * four facts, what counts toward a limit, the price at your volume, every plan side by side, what
 * AI checks cost on top, questions, and a last pick. Each section answers one question a buyer has
 * before paying, and neighbours differ in shape and ground.
 */
export function PricingPage({ locale = "en", founding = false }: { locale?: Locale; founding?: boolean }) {
  const t = getCopy(locale).pricing;
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <PricingTop interval={interval} onInterval={setInterval} t={t} founding={founding} />
        <SeamBand from={HERO_PAPER} to={{ ...DASHES, backgroundColor: INK }} kind="dissolve" seed={3} />
        <ProofStrip facts={FACTS} label="The free plan in four facts" />
        <PaperGround marks="counts" className="z-20">
          <PricingCounts />
        </PaperGround>
        <SeamBand from={GRID} to={{ backgroundColor: INK }} kind="stairs" seed={4} />
        <PricingCalc t={t} interval={interval} />
        <SeamBand from={{ backgroundColor: INK }} to={GRID} kind="scan" />
        <PaperGround marks="table">
          <PricingTable t={t} />
        </PaperGround>
        <PaperGround marks="checks">
          <PricingChecks />
        </PaperGround>
        <PaperGround marks="pricefaq">
          <Faq items={pricingPageFaqEntries(t, founding)} title="Ask before you pay." eyebrow={false} />
        </PaperGround>
        <SeamBand from={GRID} to={INK_GRID} kind="dissolve" seed={7} />
        <PricingClosing founding={founding} interval={interval} />
      </div>
    </MotionConfig>
  );
}
