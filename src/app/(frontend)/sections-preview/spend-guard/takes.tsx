"use client";

import { MotionConfig } from "framer-motion";
import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { SPEND_TAKES } from "@/components/marketing/home/rounds/spend-guard";

export function SpendTakes({ only }: { only?: number }) {
  const takes = only ? [SPEND_TAKES[only - 1]] : SPEND_TAKES;
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Hero />
        <PaperGround>{takes.map((Take, i) => <div key={i} id={`take-${only ?? i + 1}`}><Take /></div>)}</PaperGround>
      </div>
    </MotionConfig>
  );
}
