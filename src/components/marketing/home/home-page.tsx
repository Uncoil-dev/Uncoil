"use client";

import { useEffect, useSyncExternalStore } from "react";
import { MotionConfig } from "framer-motion";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";
import { AfterSignup, ForMe } from "./after";
import { ClosingWorld } from "./closing-world";
import { syncCaseFromUrl, useCase, usePicks } from "./case-state";
import { Dawn } from "./dawn";
import { Faq } from "./faq";
import { Fix } from "./fix";
import { FounderNote } from "./founder";
import { HeroWorld } from "./hero";
import { HeroAwwwards } from "./hero-awwwards";
import { HeroAlive } from "./hero-alive";
import { HeroGlow } from "./hero-glow";
import { HeroBeam, HeroSky, HeroStreak } from "./hero-demo";
import { HeroMark, HeroOrbit, HeroPulse, HeroTerminal } from "./hero-explore";
import { HeroPath, HeroPoster, HeroTrace } from "./hero-options";
import { HeroBigRobot, HeroLens, HeroRoad, HeroUncoil } from "./hero-ideas";
import { Inventory } from "./inventory";
import { Price } from "./price";
import { Product } from "./product";
import { Setup } from "./setup";
import { Tools } from "./tools";
import { Where } from "./where";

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
 * The homepage, told as one example run that the visitor picks in the hero: an empty search, a
 * retry loop, a hung tool or the wrong tool. The page starts at night while the run is broken:
 * where it broke, the same run in your logs and in Uncoil's trace view. The sun comes up as the
 * cause is found, and the rest is morning: the fix proven in Compare, what you get, setup, the
 * price, answers, a note from the builder, and the closing scene in full daylight. The robot
 * is the one character in every scene: it stands on the cause, by the trace, carries the plank
 * across the dawn and crosses the closing bridge.
 */
/** The hero under comparison: ?hero=1|2|3 picks a take, anything else keeps the current one. */
function Hero() {
  const v = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get("hero") ?? "",
    () => "",
  );
  if (v === "1") return <HeroPath />;
  if (v === "2") return <HeroTrace />;
  if (v === "3") return <HeroPoster />;
  if (v === "4") return <HeroWorld tidy={1} />;
  if (v === "5") return <HeroWorld tidy={2} />;
  if (v === "6") return <HeroUncoil />;
  if (v === "7") return <HeroBigRobot />;
  if (v === "8") return <HeroLens />;
  if (v === "9") return <HeroRoad />;
  if (v === "10") return <HeroAwwwards />;
  if (v === "11") return <HeroAlive />;
  if (v === "12") return <HeroMark />;
  if (v === "13") return <HeroTerminal />;
  if (v === "14") return <HeroPulse />;
  if (v === "15") return <HeroOrbit />;
  if (v === "16") return <HeroGlow />;
  if (v === "17") return <HeroBeam />;
  if (v === "18") return <HeroSky />;
  if (v === "19") return <HeroStreak />;
  return <HeroWorld />;
}

export function HomePage() {
  useEffect(() => syncCaseFromUrl(), []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <SmoothScroll />
        <CaseAnnouncer />
        <Hero />
        <Tools />
        <Where />
        <Product />
        <Dawn />
        <Fix />
        <AfterSignup />
        <Inventory />
        <Setup />
        <ForMe />
        <Price />
        <Faq />
        <FounderNote />
        <ClosingWorld />
      </div>
    </MotionConfig>
  );
}
