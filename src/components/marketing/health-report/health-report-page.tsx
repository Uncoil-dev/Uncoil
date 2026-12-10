"use client";

import { MotionConfig } from "framer-motion";
import { PAPER } from "@/components/marketing/home/hero";
import { DASHES, GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { ReportHero } from "./report-hero";
import { ReportQuestions } from "./report-questions";
import { ReportSteps } from "./report-steps";
import { UploadFormat } from "./upload-format";
import { WhatWeKeep } from "./what-we-keep";

const INK = { backgroundColor: "#090909" };
const STRIP = { ...DASHES, backgroundColor: "#090909" };

/**
 * The health report page, built from the homepage's parts. Each section answers one question:
 * what do I get, how does it work, is the upload format odd, do you keep my text, and what if it
 * doesn't help. Light and dark take turns, and the joins differ.
 */
export function HealthReportPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <ReportHero />
        <SeamBand from={PAPER} to={INK} kind="dissolve" seed={2} />
        <ReportSteps />
        <SeamBand from={INK} to={GRID} kind="stairs" seed={6} />
        <PaperGround marks="upload">
          <UploadFormat />
        </PaperGround>
        <SeamBand from={GRID} to={STRIP} kind="scan" seed={3} />
        <WhatWeKeep />
        <PaperGround marks="beforeBuy">
          <ReportQuestions />
        </PaperGround>
        <SeamBand from={GRID} to={INK_GRID} kind="dissolve" seed={8} />
      </div>
    </MotionConfig>
  );
}
