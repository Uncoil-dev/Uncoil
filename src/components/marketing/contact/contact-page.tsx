"use client";

import { MotionConfig } from "framer-motion";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { PAPER } from "@/components/marketing/home/hero";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { BeforeCall } from "./before-call";
import { ContactHero } from "./contact-hero";
import { FitCall } from "./fit-call";
import { LeaveNote } from "./leave-note";

const INK = { backgroundColor: "#090909" };

/**
 * The /contact page, built from the homepage's parts. Each section answers one question: how do I
 * reach you, is a call worth my time, what should I bring, and can I just write.
 */
export function ContactPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <ContactHero />
        <SeamBand from={PAPER} to={INK} kind="stairs" seed={2} />
        <FitCall />
        <SeamBand from={INK} to={GRID} kind="dissolve" seed={7} />
        <PaperGround marks="ruled">
          <BeforeCall />
        </PaperGround>
        <PaperGround marks="post">
          <LeaveNote />
        </PaperGround>
        <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={9} />
      </div>
    </MotionConfig>
  );
}
