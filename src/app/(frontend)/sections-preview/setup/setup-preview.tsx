"use client";

import { MotionConfig } from "framer-motion";
import { Hero } from "@/components/marketing/home/hero";
import { SETUP_TAKES } from "@/components/marketing/home/rounds/setup-takes";

export function SetupPreview({ v }: { v: number }) {
  const Take = SETUP_TAKES[Math.min(Math.max(v, 1), SETUP_TAKES.length) - 1];
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Hero />
        <Take />
      </div>
    </MotionConfig>
  );
}
