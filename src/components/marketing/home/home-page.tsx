"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { ForYou } from "./after";
import { Closing } from "./closing";
import { syncCaseFromUrl, useCase, usePicks } from "./case-state";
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
import { PAPER as HERO_PAPER } from "./hero";
import { DASHES } from "./rounds/broke-simple";
import { GRID, GRID_RICH, INK_GRID } from "./paper";

const INK = "#090909";
/** Each seam is drawn in the textures of the two sections it joins. */
const SKIN = {
  hero: HERO_PAPER,
  proof: { ...DASHES, backgroundColor: INK },
  paper: GRID,
  paperRich: GRID_RICH,
  live: { backgroundColor: INK },
  close: INK_GRID,
};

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
        <SeamBand from={SKIN.hero} to={SKIN.proof} seed={1} />
        <ProofStrip />
        <PaperGround marks="broke" rich>
          <BrokeBento />
        </PaperGround>
        <PaperGround marks="fix">
          <Fix />
        </PaperGround>
        <SeamBand from={SKIN.paper} to={SKIN.live} kind="stairs" />
        <Live />
        <PaperGround marks="costs" className="z-20">
          <Money />
        </PaperGround>
        <PaperGround marks="works" rich>
          <StackV5 />
        </PaperGround>
        <PaperGround marks="setup">
          <Setup gateway title="Change one line. See every AI call." lede="Point your OpenAI or Anthropic client at Uncoil and each call shows up as a trace with its cost. Or paste one prompt into your coding agent and it sets everything up." />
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
        <SeamBand from={SKIN.paperRich} to={SKIN.close} kind="dissolve" seed={5} />
        <Closing />
      </div>
    </MotionConfig>
  );
}
