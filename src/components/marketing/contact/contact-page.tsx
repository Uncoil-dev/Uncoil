"use client";

import { MotionConfig } from "framer-motion";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { PAPER } from "@/components/marketing/home/hero";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { ContactHero } from "./contact-hero";
import { IsItAFit } from "./is-it-a-fit";
import { LeaveNote } from "./leave-note";
import { WhatToSend } from "./what-to-send";

const INK = { backgroundColor: "#090909" };

/**
 * The /contact page, built from the homepage's parts. Each section answers one question: how do I
 * reach you, is my failure a fit, what should I send, and can I use a form instead.
 */
export function ContactPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <ContactHero />
        <SeamBand from={PAPER} to={INK} kind="stairs" seed={2} />
        <IsItAFit />
        <SeamBand from={INK} to={GRID} kind="dissolve" seed={7} />
        <PaperGround marks="ruled">
          <WhatToSend />
        </PaperGround>
        <PaperGround marks="post">
          <LeaveNote />
        </PaperGround>
        <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={9} />
      </div>
    </MotionConfig>
  );
}
