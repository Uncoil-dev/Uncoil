"use client";

import { Suspense } from "react";
import { MotionConfig } from "framer-motion";
import { Cause } from "@/components/marketing/home/real/cause";
import { Loop } from "@/components/marketing/home/real/loop";
import { DataPath } from "@/components/marketing/home/real/path";
import { Plumbing } from "@/components/marketing/home/real/plumbing";
import { MorningAnswer } from "@/components/marketing/home/rounds/morning-answer";
import { SpotlightTour } from "@/components/marketing/home/rounds/spotlight-tour";
import { RealScreens } from "@/components/marketing/home/real/screens";
import { VerifyTakes } from "@/components/marketing/home/rounds/verify";

/** Hidden, not indexed: homepage section candidates, built from real product screens. */
export default function SectionsPreviewPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Suspense><VerifyTakes /></Suspense>
        <SpotlightTour />
        <MorningAnswer />
        <RealScreens />
        <Plumbing />
        <Loop />
        <Cause />
        <DataPath />
      </div>
    </MotionConfig>
  );
}
