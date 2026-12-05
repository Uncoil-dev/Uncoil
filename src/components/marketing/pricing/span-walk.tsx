"use client";

import { useEffect, useRef, useState } from "react";
import { CREAM, INK, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { LABEL } from "@/components/marketing/home/ui";

/** One typical run, in the order its steps happen. Each step is one span. */
export const RUN_STEPS = ["Agent", "Model", "Tool", "Model", "Tool", "Model", "Tool", "Model", "Model"] as const;

const STEP_MS = 650;
const HOLD_MS = 2600;

// A 3x5 face for 0 to 9, read row by row.
const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111"];

function digit(px: Px, d: number, x: number, y: number, color: number) {
  const g = DIGITS[d];
  for (let k = 0; k < 15; k++) if (g[k] === "1") px.set(x + (k % 3), y + Math.floor(k / 3), color);
}

/** Centre of stone `i`: the strip is split into nine equal columns, matching the labels under it. */
const stoneX = (w: number, i: number, n: number) => Math.round(((i + 0.5) / n) * w);

/**
 * The robot walks one run: every stone it reaches is one span, lights up and gets its number.
 * The count beside it goes up with each step, then the run starts again.
 */
export function SpanWalk({ steps = RUN_STEPS, line = "One run of a support agent. Every step it takes is one span: the run itself, each model call and each tool call." }: { steps?: readonly string[]; line?: string }) {
  const calm = useCalm();
  const total = steps.length;
  const [step, setStep] = useState<number>(total);
  const ref = useRef<HTMLCanvasElement>(null);
  const lit = useRef<number>(total);
  const x = useRef<number | null>(null);
  const last = useRef(0);

  useEffect(() => {
    if (calm) return;
    let n = 0;
    let timer = 0;
    const tick = () => {
      n = n >= total ? 0 : n + 1;
      setStep(n);
      timer = window.setTimeout(tick, n === total ? HOLD_MS : n === 0 ? 500 : STEP_MS);
    };
    timer = window.setTimeout(tick, 400);
    return () => window.clearTimeout(timer);
  }, [calm, total]);

  const shown: number = Math.min(calm ? total : step, total);
  useEffect(() => {
    lit.current = shown;
  }, [shown]);

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const dt = Math.min(0.1, Math.max(0, seconds - last.current));
      last.current = seconds;
      const gy = px.h - 3;
      const n = lit.current;
      const goal = n === 0 ? -8 : stoneX(px.w, n - 1, total);
      if (x.current === null || calm || (n === 0 && x.current > goal)) x.current = goal;
      const speed = Math.max(60, px.w / 2.5);
      const moving = Math.abs(goal - x.current) > 0.5;
      if (moving) x.current += Math.sign(goal - x.current) * Math.min(Math.abs(goal - x.current), speed * dt);

      px.clear(INK);
      // Ground: one cream line with sparse soil under it.
      px.rect(0, gy, px.w, 1, CREAM);
      px.dither(0, gy + 1, px.w, px.h - gy - 1, 0.12, CREAM);
      for (let i = 0; i < total; i++) {
        const cx = stoneX(px.w, i, total);
        // A stone lights when the robot reaches it.
        const on = i < n && x.current >= cx - 1;
        px.rect(cx - 5, gy - 3, 11, 3, INK);
        if (on) px.rect(cx - 5, gy - 3, 11, 3, CREAM);
        else {
          px.rect(cx - 5, gy - 3, 11, 1, CREAM);
          px.rect(cx - 5, gy - 3, 1, 3, CREAM);
          px.rect(cx + 5, gy - 3, 1, 3, CREAM);
        }
        if (on) {
          // The step's number on a small board above the stone; the newest one is yellow.
          const newest = i === n - 1 && !moving;
          const by = gy - 30;
          px.rect(cx - 5, by, 11, 9, newest ? YELLOW : CREAM);
          px.rect(cx - 4, by + 1, 9, 7, newest ? YELLOW : INK);
          digit(px, Math.floor((i + 1) / 10), cx - 3, by + 2, newest ? INK : CREAM);
          digit(px, (i + 1) % 10, cx + 1, by + 2, newest ? INK : CREAM);
          px.rect(cx, by + 9, 1, 4, CREAM);
        }
      }
      if (x.current > -6) robotInFront(px, Math.round(x.current), gy - 3, moving ? Math.floor(seconds * 8) : 0, false, false, { solid: true });
    },
    { still: calm, redraw: `${total}-${shown}` },
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <p className="font-pixel text-[clamp(3.5rem,7vw,6rem)] leading-[0.8] tracking-[-0.08em]" aria-live="off">
          <span className="text-[#f4d44d]">{shown}</span> <span className="text-[0.55em] tracking-[-0.05em]">{shown === 1 ? "span" : "spans"}</span>
        </p>
        <p className="max-w-sm text-[15px] leading-6 text-[#eceae3]/70">{line}</p>
      </div>
      <div className="mt-8 h-[180px] md:h-[200px]" aria-hidden="true">
        <canvas ref={ref} className="block [image-rendering:pixelated]" />
      </div>
      <ol className="grid border-t-2 border-[#eceae3]" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }} aria-label="The steps of one run">
        {steps.map((s, i) => (
          <li key={i} className={`py-3 text-center transition-opacity ${i < shown ? "opacity-100" : "opacity-60"} ${LABEL} max-sm:text-[8px] max-sm:tracking-[0.04em]`}>
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}
