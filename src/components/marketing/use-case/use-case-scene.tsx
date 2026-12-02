"use client";

import { useRef } from "react";
import { ICONS, type IconName } from "@/components/marketing/feature/feature-icons";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { hash } from "@/components/marketing/home/math";
import { CREAM, INK, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

const STEP = 1.15; // seconds per stone
const HOLD = 3.6; // seconds the finished run stays up

/** Draws a 12 by 12 icon in one colour, each of its pixels `s` cells wide. */
function stamp(px: Px, name: IconName, x: number, y: number, s: number, c: number) {
  ICONS[name].forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== ".") px.rect(x + i * s, y + j * s, s, s, c);
  });
}

/**
 * One run of one kind of agent on the page grid. The robot walks the run a stone at a time and
 * every stone it reaches hangs that step's icon in the sky above it. The step that went wrong is
 * the one yellow icon, and the robot looks up at it. With `laying` the robot is building the path
 * instead: it carries each stone in over its head and sets it down, and nothing is marked as wrong.
 */
export function UseCaseScene({ icons, hot, laying = false, className = "" }: { icons: readonly IconName[]; hot: number; laying?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const x = useRef<number | null>(null);
  const last = useRef(0);
  const n = icons.length;

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const dt = Math.min(0.1, Math.max(0, seconds - last.current));
      last.current = seconds;
      const period = n * STEP + HOLD;
      const lit = calm ? n : Math.min(n, Math.floor((seconds % period) / STEP));
      const gy = px.h - 3;
      const gap = px.w / n;
      const stoneX = (i: number) => Math.round((i + 0.5) * gap);
      const goal = lit === 0 ? -8 : stoneX(lit - 1);
      if (x.current === null || calm || (lit === 0 && x.current > goal)) x.current = goal;
      const moving = Math.abs(goal - x.current) > 0.5;
      if (moving) x.current += Math.sign(goal - x.current) * Math.min(Math.abs(goal - x.current), Math.max(60, px.w / 2.5) * dt);
      const rx = Math.round(x.current);
      // Icons are drawn double size wherever the stones stand far enough apart.
      const s = gap >= 34 && gy >= 49 ? 2 : 1;
      const iconY = gy - 23 - 12 * s - (s === 1 ? 3 : 0);

      px.clear(INK);
      for (let k = 0; k < Math.round(px.w / 8); k++) px.set(Math.floor(hash(k, 11) * px.w), Math.floor(hash(k, 29) * (gy - 8)), CREAM);
      px.rect(0, gy, px.w, 1, CREAM);
      px.dither(0, gy + 1, px.w, px.h - gy - 1, 0.12, CREAM);
      for (let i = 0; i < n; i++) {
        const cx = stoneX(i);
        const on = i < lit && rx >= cx - 1;
        px.rect(cx - 5, gy - 3, 11, 3, on ? (i === hot ? YELLOW : CREAM) : INK);
        if (!on) {
          px.rect(cx - 5, gy - 3, 11, 1, CREAM);
          px.rect(cx - 5, gy - 3, 1, 3, CREAM);
          px.rect(cx + 5, gy - 3, 1, 3, CREAM);
          continue;
        }
        // Clear the stars behind the icon so it reads as one shape.
        px.rect(cx - 6 * s - 2, iconY - 2, 12 * s + 4, 12 * s + 4, INK);
        stamp(px, icons[i], cx - 6 * s, iconY, s, i === hot ? YELLOW : CREAM);
      }
      const atHot = !moving && lit - 1 === hot;
      if (rx > -6) robotInFront(px, rx, gy - 3, moving ? Math.floor(seconds * 8) : 0, atHot && !laying, true, { solid: true, plank: laying && moving && lit > 0 });
    },
    { still: calm, redraw: icons.join() },
  );

  return (
    <div className={className} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
