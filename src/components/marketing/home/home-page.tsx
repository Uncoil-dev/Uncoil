"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { ForMe } from "./after";
import { ClosingWorld } from "./closing-world";
import { syncCaseFromUrl, useCase, usePicks } from "./case-state";
import { Dawn } from "./dawn";
import { Faq } from "./faq";
import { Fix } from "./fix";
import { FounderNote } from "./founder";
import { Hero } from "./hero";
import { PaperGround } from "./paper";
import { PictureFirstPlus } from "./rounds/broke-layouts";
import { Night } from "./rounds/broke-wild";
import { Alerts } from "./rounds/alerts";
import { CostsNight } from "./rounds/costs-night";
import { ErrorGroups } from "./rounds/error-groups";
import { ProofStrip } from "./rounds/proof-strip";
import { Security } from "./rounds/security";
import { StackV5 } from "./rounds/stack-v5";
import { SpendGuard } from "./rounds/spend-guard";
import { CasePicker } from "./case-picker";
import { Inventory } from "./inventory";
import { Price } from "./price";
import { Setup } from "./setup";

/** One visually hidden live region: says which example the page now tells after the visitor picks one. */
function CaseAnnouncer() {
  const c = useCase();
  const picks = usePicks();
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {picks ? `Now showing the example: ${c.label}.` : ""}
    </p>
  );
}

/**
 * The homepage. The hero shows the headline over the live demo dashboard; just below it the
 * visitor picks one example run (an empty search, a retry loop, a hung tool or the wrong tool)
 * and the rest of the page tells that one. The page starts at night while the run is broken:
 * where it broke, the same run in your logs and in Uncoil's trace view. The sun comes up as the
 * cause is found, and the rest is morning: the fix proven in Compare, what you get, setup, the
 * price, answers, a note from the builder, and the closing scene in full daylight. The robot
 * is the one character in every scene: it stands on the cause, by the trace, carries the plank
 * across the dawn and crosses the closing bridge.
 */
export function HomePage() {
  useEffect(() => syncCaseFromUrl(), []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <SmoothScroll />
        <CaseAnnouncer />
        <Hero />
        <PaperGround marks="facts">
          <ProofStrip />
        </PaperGround>
        <div className="bg-[#090909] pt-6 text-[#eceae3]">
          <CasePicker />
        </div>
        <PaperGround marks="broke" rich>
          <PictureFirstPlus />
        </PaperGround>
        <PaperGround marks="trace">
          <Night />
        </PaperGround>
        <Dawn />
        <Fix />
        <PaperGround marks="costs">
          <CostsNight />
        </PaperGround>
        <PaperGround marks="errors">
          <ErrorGroups />
        </PaperGround>
        <PaperGround marks="alerts">
          <Alerts />
        </PaperGround>
        <PaperGround marks="guard">
          <SpendGuard />
        </PaperGround>
        <Inventory />
        <PaperGround marks="works" rich>
          <StackV5 />
        </PaperGround>
        <Setup />
        <ForMe />
        <PaperGround marks="secure">
          <Security />
        </PaperGround>
        <Price />
        <Faq />
        <FounderNote />
        <ClosingWorld />
      </div>
    </MotionConfig>
  );
}
