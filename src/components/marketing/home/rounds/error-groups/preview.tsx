"use client";

import { MotionConfig } from "framer-motion";
import { Hero } from "../../hero";
import { PaperGround } from "../../paper";
import { TAKES } from "./takes";

/** The real hero, then one take (v = 1..5) or all five in order. */
export function ErrorTakes({ v }: { v: number }) {
  const picked = v >= 1 && v <= TAKES.length ? [TAKES[v - 1]] : TAKES;
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <Hero />
        <PaperGround>{picked.map((Take, i) => <Take key={i} />)}</PaperGround>
      </div>
    </MotionConfig>
  );
}
