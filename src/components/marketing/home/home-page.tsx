"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { ForYou } from "./after";
import { Closing } from "./closing";
import { syncCaseFromUrl, useCase, usePicks } from "./case-state";
import { Dawn } from "./dawn";
import { Faq } from "./faq";
import { Fix } from "./fix";
import { FounderNote } from "./founder";
import { Hero } from "./hero";
import { PaperGround } from "./paper";
import { BrokeBento } from "./rounds/broke-bento";
import { Live } from "./rounds/live";
import { Money } from "./rounds/money";
import { ProofStrip } from "./rounds/proof-strip";
import { Security } from "./rounds/security";
import { StackV5 } from "./rounds/stack-v5";
import { Price } from "./price";
import { Setup } from "./setup";
import { SeamBand } from "./seam-band";

const INK = "#090909";
const CREAM = "#eceae3";
/** The paper the textured sections sit on. */
const PAPER = "#e7e5dd";

/** One visually hidden live region: says which example the page now tells after the visitor picks one. */
function CaseAnnouncer() {
  const c = useCase();
  const picks = usePicks();
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {picks ? `Now showing the example: ${c.label}.` : ""}
    </p>
  );
}

/**
 * The homepage. The hero, one screen tall, shows the headline over the live demo dashboard;
 * the page then tells one example run (an `?case=` link can pick another). Each section answers one buyer question, and
 * neighbours differ in shape: where it broke at night, the sun comes up, the fix proven in
 * Compare, what it costs and how runaway spend is stopped, what happens when it fails in
 * production, the stack it works with, setup, security, the price and who it is for, answers,
 * a note from the builder, and the closing scene in full daylight.
 */
export function HomePage() {
  useEffect(() => syncCaseFromUrl(), []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <SmoothScroll />
        <CaseAnnouncer />
        <Hero />
        <SeamBand from={CREAM} to={INK} seed={1} />
        <ProofStrip />
        <SeamBand from={INK} to={PAPER} seed={2} />
        <PaperGround marks="broke" rich>
          <BrokeBento />
        </PaperGround>
        <SeamBand from={PAPER} to={INK} seed={3} />
        <Dawn />
        <PaperGround marks="fix">
          <Fix />
        </PaperGround>
        <SeamBand from={PAPER} to={INK} seed={5} />
        <Live />
        <SeamBand from={INK} to={PAPER} seed={6} />
        <PaperGround marks="costs">
          <Money />
        </PaperGround>
        <PaperGround marks="works" rich>
          <StackV5 />
        </PaperGround>
        <PaperGround marks="setup">
          <Setup />
        </PaperGround>
        <PaperGround marks="secure">
          <Security />
        </PaperGround>
        <PaperGround marks="price" rich>
          <Price />
          <ForYou />
        </PaperGround>
        <PaperGround marks="answers">
          <Faq />
        </PaperGround>
        <PaperGround marks="note" rich>
          <FounderNote />
        </PaperGround>
        <SeamBand from={PAPER} to={INK} seed={7} />
        <Closing />
      </div>
    </MotionConfig>
  );
}
