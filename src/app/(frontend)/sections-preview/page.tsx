"use client";

import { Suspense } from "react";
import { MotionConfig } from "framer-motion";
import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { Cause } from "@/components/marketing/home/real/cause";
import { Loop } from "@/components/marketing/home/real/loop";
import { DataPath } from "@/components/marketing/home/real/path";
import { Plumbing } from "@/components/marketing/home/real/plumbing";
import { RealScreens } from "@/components/marketing/home/real/screens";
import { MorningAnswer } from "@/components/marketing/home/rounds/morning-answer";
import { SpotlightTour } from "@/components/marketing/home/rounds/spotlight-tour";
import { VerifyTakes } from "@/components/marketing/home/rounds/verify";

/** Hidden, not indexed: homepage section candidates under the live hero, on the shared paper ground. */
export default function SectionsPreviewPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#090909]">
        <Hero />
        <PaperGround>
          <Suspense><VerifyTakes /></Suspense>
          <SpotlightTour />
          <MorningAnswer />
          <RealScreens />
          <Plumbing />
          <Loop />
          <Cause />
          <DataPath />
        </PaperGround>
      </div>
    </MotionConfig>
  );
}
