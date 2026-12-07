"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { syncCaseFromUrl } from "../case-state";
import type { LiveFacts } from "./live";
import { Hero } from "../hero";
import { AlertsSection } from "./alerts";
import { DataSection } from "./data";
import { FixSection } from "./fix";
import { GroupsSection } from "./groups";
import { GuardSection } from "./guard";
import { PriceSection } from "./price";
import { VolumeSection } from "./volume";
import { AgentSetupSection, PartsSection, ReleaseSection, StackSection } from "./more-a";
import { LogosSection, NewsletterSection, NumbersSection, OpenSourceSection, QuoteSection, SecuritySection, SlackSection } from "./more-b";
import { LiveSection, ProofSection, QuestionTabs } from "./more-c";

/** The trial sections stacked under the unchanged hero, to see them in place next to the real page. */
export function SectionsPreview({ live }: { live: LiveFacts | null }) {
  useEffect(() => syncCaseFromUrl(), []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#090909]">
        <SmoothScroll />
        <Hero />
        <ProofSection live={live} />
        <QuestionTabs />
        <LiveSection live={live} />
        <GuardSection />
        <GroupsSection />
        <FixSection />
        <AlertsSection />
        <ReleaseSection />
        <SlackSection />
        <AgentSetupSection />
        <StackSection />
        <PartsSection />
        <DataSection />
        <OpenSourceSection />
        <SecuritySection />
        <NumbersSection />
        <QuoteSection />
        <LogosSection />
        <VolumeSection />
        <PriceSection />
        <NewsletterSection />
      </div>
    </MotionConfig>
  );
}
