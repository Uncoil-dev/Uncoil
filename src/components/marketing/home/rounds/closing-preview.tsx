"use client";

import { MotionConfig } from "framer-motion";
import { PaperGround } from "../paper";
import { CLOSING_NAMES, CLOSING_TAKES } from "./closing-takes";

/** Shows one closing take (v = 1..5), or all five in a row with a plain name strip above each. */
export function ClosingPreview({ v }: { v: number }) {
  const picked = v >= 1 && v <= CLOSING_TAKES.length ? [v - 1] : CLOSING_TAKES.map((_, i) => i);
  return (
    <MotionConfig reducedMotion="user">
      <PaperGround>
        {/* The closing section sits at the end of a long page; this room lets its scroll motion play from the start. */}
        <p className="flex h-[90vh] items-end justify-center pb-10 font-mono text-xs uppercase tracking-[0.16em] text-black/50">Scroll down</p>
        {picked.map((i) => {
          const Take = CLOSING_TAKES[i];
          return (
            <div key={i}>
              {picked.length > 1 && <p className="bg-[#090909] px-5 py-3 font-mono text-xs uppercase tracking-[0.16em] text-[#eceae3]">Closing {i + 1} · {CLOSING_NAMES[i]}</p>}
              <Take />
            </div>
          );
        })}
      </PaperGround>
    </MotionConfig>
  );
}
