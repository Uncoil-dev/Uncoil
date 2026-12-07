"use client";

import { MotionConfig } from "framer-motion";
import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { FAQ_TAKES } from "@/components/marketing/home/rounds/faq-takes";

export function FaqTake({ v }: { v: number }) {
  const Take = FAQ_TAKES[Math.min(Math.max(v, 1), FAQ_TAKES.length) - 1];
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Hero />
        <PaperGround>
          <Take />
        </PaperGround>
      </div>
    </MotionConfig>
  );
}
