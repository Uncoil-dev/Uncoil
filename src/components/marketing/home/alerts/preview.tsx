"use client";

import { MotionConfig } from "framer-motion";
import { Hero } from "../hero";
import { PaperGround } from "../paper";
import { AlertSpotlight } from "./alert-spotlight";
import { LiveLine } from "./live-line";
import { TapThrough } from "./tap-through";
import { TwoPings } from "./two-pings";
import { ZoomDrill } from "./zoom-drill";

/** The five alerts takes, in the order they were shown. */
export const TAKES = [TapThrough, TwoPings, LiveLine, AlertSpotlight, ZoomDrill] as const;

/** The real hero, then one take (v = 1 to 5) or all of them (any other v), on the shared paper ground. */
export function AlertsPreview({ v }: { v: number }) {
  const picked = v >= 1 && v <= TAKES.length ? [TAKES[v - 1]] : TAKES;
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#090909]">
        <Hero />
        <PaperGround>{picked.map((Take, i) => <Take key={i} />)}</PaperGround>
      </div>
    </MotionConfig>
  );
}
