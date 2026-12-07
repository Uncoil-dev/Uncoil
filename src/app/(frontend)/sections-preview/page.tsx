"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { Cause } from "@/components/marketing/home/real/cause";
import { Loop } from "@/components/marketing/home/real/loop";
import { DataPath } from "@/components/marketing/home/real/path";
import { Plumbing } from "@/components/marketing/home/real/plumbing";
import { MorningAnswer } from "@/components/marketing/home/rounds/morning-answer";
import { SpotlightTour } from "@/components/marketing/home/rounds/spotlight-tour";
import { RealScreens } from "@/components/marketing/home/real/screens";
import { YOUR_DATA_TAKES } from "@/components/marketing/home/rounds/your-data";

/** `?v=data-1` to `?v=data-5` shows one take of the your-data section on its own. */
function DataTake() {
  const v = useSearchParams().get("v") ?? "";
  const Take = YOUR_DATA_TAKES[Number(v.replace("data-", "")) - 1];
  return v.startsWith("data-") && Take ? <Take /> : null;
}

/** Hidden, not indexed: homepage section candidates, built from real product screens. */
export default function SectionsPreviewPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Suspense fallback={null}><DataTake /></Suspense>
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
