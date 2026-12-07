"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { syncCaseFromUrl } from "../case-state";
import { Hero } from "../hero";
import { AlertsSection } from "./alerts";
import { DataSection } from "./data";
import { FixSection } from "./fix";
import { GroupsSection } from "./groups";
import { GuardSection } from "./guard";
import { PriceSection } from "./price";
import { VolumeSection } from "./volume";

/** The seven trial sections stacked under the unchanged hero, to see them in place next to the real page. */
export function SectionsPreview() {
  useEffect(() => syncCaseFromUrl(), []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#090909]">
        <SmoothScroll />
        <Hero />
        <GuardSection />
        <GroupsSection />
        <FixSection />
        <AlertsSection />
        <DataSection />
        <VolumeSection />
        <PriceSection />
      </div>
    </MotionConfig>
  );
}
