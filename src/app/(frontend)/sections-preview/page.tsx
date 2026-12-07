"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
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
import { YOUR_DATA_TAKES } from "@/components/marketing/home/rounds/your-data";
import { YOUR_DATA_BOLD } from "@/components/marketing/home/rounds/your-data-bold";

/** `?v=data-1`..`data-5` (round 1) and `?v=bold-1`..`bold-5` (round 2) show one your-data take first. */
function DataTake() {
  const v = useSearchParams().get("v") ?? "";
  const set = v.startsWith("bold-") ? YOUR_DATA_BOLD : v.startsWith("data-") ? YOUR_DATA_TAKES : null;
  const Take = set?.[Number(v.split("-")[1]) - 1];
  return Take ? <Take /> : null;
}

/** Hidden, not indexed: homepage section candidates under the live hero, on the shared paper ground. */
export default function SectionsPreviewPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#090909]">
        <Hero />
        <PaperGround>
          <Suspense fallback={null}><DataTake /></Suspense>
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
