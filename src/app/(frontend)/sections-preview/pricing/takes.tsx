"use client";

import { MotionConfig } from "framer-motion";
import { PaperGround } from "@/components/marketing/home/paper";
import { PRICING_TAKES } from "@/components/marketing/home/rounds/pricing-takes";

export function PricingTakes({ v }: { v: number }) {
  const shown = v >= 1 && v <= PRICING_TAKES.length ? [PRICING_TAKES[v - 1]] : PRICING_TAKES;
  return (
    <MotionConfig reducedMotion="user">
      <PaperGround>
        {shown.map((Take, i) => <Take key={i} />)}
      </PaperGround>
    </MotionConfig>
  );
}
