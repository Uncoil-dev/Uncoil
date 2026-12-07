"use client";

import { MotionConfig } from "framer-motion";
import { Hero } from "../hero";
import { Channels } from "./channels";
import { ClickThrough } from "./click-through";
import { QuietTimeline } from "./quiet-timeline";
import { RuleSentence } from "./rule-sentence";
import { RulesPage } from "./rules-page";

/** The five alerts takes, in the order they were shown. */
export const TAKES = [ClickThrough, RulesPage, QuietTimeline, Channels, RuleSentence] as const;

/** The real hero, then one take (v = 1 to 5) or all of them (any other v). */
export function AlertsPreview({ v }: { v: number }) {
  const picked = v >= 1 && v <= TAKES.length ? [TAKES[v - 1]] : TAKES;
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Hero />
        {picked.map((Take, i) => <Take key={i} />)}
      </div>
    </MotionConfig>
  );
}
