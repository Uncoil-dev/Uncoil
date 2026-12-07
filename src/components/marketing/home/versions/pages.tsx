"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { syncCaseFromUrl } from "../case-state";
import { ClosingWorld } from "../closing-world";
import { Hero } from "../hero";
import { GroupsSection } from "../new-sections/groups-section";
import { GuardSection } from "../new-sections/guard-section";
import { PriceSection } from "../new-sections/price-section";
import { Bento, FaqDark, FixHandoff, PlatformDiagram, ProofRail, QuestionTabs, RunWalk, Setup3, TraceDeepDive } from "./sections";

/** The current hero, untouched, then whichever sections the trial version stacks under it. */
function Shell({ children }: { children: ReactNode }) {
  useEffect(() => syncCaseFromUrl(), []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#090909]">
        <SmoothScroll />
        <Hero />
        {children}
        <ClosingWorld />
      </div>
    </MotionConfig>
  );
}

/** Version A: the buyer's questions as tabs, each answered with the product drawn next to it. */
export function HomeA() {
  return (
    <Shell>
      <ProofRail />
      <QuestionTabs />
      <GroupsSection />
      <FixHandoff />
      <Setup3 />
      <PriceSection />
      <FaqDark />
    </Shell>
  );
}

/** Version B: a map of how it fits, a grid of the parts, then the trace in full. */
export function HomeB() {
  return (
    <Shell>
      <ProofRail />
      <PlatformDiagram />
      <Bento />
      <TraceDeepDive />
      <GuardSection />
      <Setup3 />
      <PriceSection />
      <FaqDark />
    </Shell>
  );
}

/** Version C: one failed run told start to finish, then what it costs and how to start. */
export function HomeC() {
  return (
    <Shell>
      <ProofRail />
      <RunWalk />
      <PlatformDiagram />
      <PriceSection />
      <Setup3 />
      <FaqDark />
    </Shell>
  );
}
