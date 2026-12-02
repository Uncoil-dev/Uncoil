"use client";

import { useRef } from "react";
import { CREAM, INK, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { hash } from "@/components/marketing/home/math";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

export type SceneKind = "trace" | "cost" | "tools" | "models" | "failures" | "evaluation" | "control" | "reports" | "lifecycle";

/** What a scene's mark is drawn with: the stone it belongs to and the free sky above the robot. */
type Mark = {
  px: Px;
  /** Stone index and how many stones there are. */
  i: number;
  n: number;
  /** Centre column of the stone and the distance to the next one. */
  cx: number;
  gap: number;
  /** First and last free row above the robot's head, and the row the stones stand on. */
  top: number;
  bottom: number;
  ground: number;
  /** The stone the robot is standing on right now. */
  newest: boolean;
  /** Column the robot is at. */
  robot: number;
  seconds: number;
};

const STONES = 7;
const STEP = 0.95; // seconds per stone
const HOLD = 3.2; // seconds the finished run stays up

// The one step of the run each scene points at, in yellow.
const HOT = 4;

const outline = (px: Px, x: number, y: number, w: number, h: number, c: number) => {
  px.rect(x, y, w, 1, c);
  px.rect(x, y + h - 1, w, 1, c);
  px.rect(x, y, 1, h, c);
  px.rect(x + w - 1, y, 1, h, c);
};
const stem = (px: Px, x: number, from: number, to: number) => {
  for (let y = from; y < to; y += 2) px.set(x, y, CREAM);
};

/** Trace viewer: every step adds its bar to a waterfall; the run's own bar grows with the walk. */
function trace({ px, i, n, cx, gap, top, bottom, robot }: Mark) {
  top -= 1;
  const lens = [0, 0.7, 0.9, 0.6, 2.2, 0.5, 0.4];
  const y = top + i * Math.max(2, Math.floor((bottom - top + 1) / n));
  if (i === 0) px.rect(cx - 5, y, Math.max(11, robot - cx + 10), 2, CREAM);
  else px.rect(cx - 5, y, Math.min(Math.round(lens[i] * gap), px.w - cx), 2, i === HOT ? YELLOW : CREAM);
  stem(px, cx - 5, y + 3, bottom + 2);
}

/** Where a column standing on a stone ends: on the stone, or over the robot's head while it stands there. */
const base = (ground: number, newest: boolean) => (newest ? ground - 17 : ground);

/** Where the spending ceiling sits, as a share of the sky from the top. */
const CEILING = 0.3;
const SPEND = [0.3, 0.38, 0.28, 0.42, 1, 0.5, 0.34];

/** Cost dashboard: every step stacks what it cost on its stone; one step costs far more than the rest. */
function cost({ px, i, cx, top, ground, newest }: Mark) {
  const y = ground - Math.max(3, Math.round(SPEND[i] * (ground - top)));
  const h = base(ground, newest) - y;
  if (h <= 0) return;
  if (i === HOT) px.rect(cx - 5, y, 11, h, YELLOW);
  else px.dither(cx - 5, y, 11, h, 0.5, CREAM);
  px.rect(cx - 5, y, 11, 1, i === HOT ? YELLOW : CREAM);
}

/** Tool calls: every other step plugs into a tool above it; one of them comes back broken. */
function tools({ px, i, cx, top, bottom }: Mark) {
  if (i % 2 === 0) {
    px.rect(cx - 1, bottom - 2, 3, 3, CREAM);
    return;
  }
  const bad = i === 3;
  const y = top + 2 + (i % 4);
  stem(px, cx, y + 9, bottom + 2);
  px.rect(cx - 5, y, 11, 8, bad ? YELLOW : CREAM);
  px.rect(cx - 3, y + 2, 2, 4, INK);
  px.rect(cx + 2, y + 2, 2, 4, INK);
  if (bad) {
    px.rect(cx - 3, y + 2, 7, 4, YELLOW);
    for (let k = 0; k < 4; k++) {
      px.set(cx - 2 + k, y + 2 + k, INK);
      px.set(cx + 1 - k, y + 2 + k, INK);
    }
  }
}

/** LLM calls: every call writes its tokens as short lines; one call writes far too many. */
function models({ px, i, cx, top, bottom, newest, seconds }: Mark) {
  const lines = [2, 3, 2, 3, 9, 3, 2][i];
  const shown = newest ? Math.min(lines, 1 + Math.floor((seconds * 9) % (lines + 6))) : lines;
  for (let k = 0; k < Math.min(shown, Math.floor((bottom - top) / 2)); k++) {
    const y = bottom - 1 - k * 2;
    const w = 5 + Math.round(hash(i * 13 + k, 7) * 6);
    px.rect(cx - 5, y, w, 1, i === HOT ? YELLOW : CREAM);
  }
}

/** Failure analysis: the run goes fine until one step; that step is flagged where it broke. */
function failures({ px, i, cx, top, bottom }: Mark) {
  if (i < HOT) {
    px.rect(cx - 1, bottom - 2, 3, 3, CREAM);
    return;
  }
  if (i > HOT) return;
  const y = top + 3;
  px.rect(cx - 5, y, 11, 12, YELLOW);
  px.rect(cx - 1, y + 2, 3, 5, INK);
  px.rect(cx - 1, y + 8, 3, 2, INK);
  stem(px, cx, y + 13, bottom + 2);
}

/** Evaluation engine: every step is checked and gets a tick, or the one cross. */
function evaluation({ px, i, cx, top, bottom }: Mark) {
  const y = top + 4 + (i % 2) * 3;
  const bad = i === HOT;
  px.rect(cx - 5, y, 11, 9, bad ? YELLOW : CREAM);
  if (bad)
    for (let k = 0; k < 5; k++) {
      px.set(cx - 2 + k, y + 2 + k, INK);
      px.set(cx + 2 - k, y + 2 + k, INK);
    }
  else {
    for (let k = 0; k < 3; k++) px.set(cx - 3 + k, y + 4 + k, INK);
    for (let k = 0; k < 5; k++) px.set(cx - 1 + k, y + 6 - k, INK);
  }
  stem(px, cx, y + 10, bottom + 2);
}

/** Runtime control: spend stacks up under a ceiling; the step that would break it is cut off there. */
function control({ px, i, cx, top, ground, newest }: Mark) {
  const room = ground - top;
  const ceiling = top + Math.round(room * CEILING);
  const y = Math.max(ceiling + 1, ground - Math.max(3, Math.round(SPEND[i] * room)));
  if (base(ground, newest) > y) {
    px.dither(cx - 5, y, 11, base(ground, newest) - y, 0.5, CREAM);
    px.rect(cx - 5, y, 11, 1, CREAM);
  }
  if (i === HOT) px.rect(cx - 6, ceiling - 1, 13, 3, YELLOW);
}

/** Project reports: every step leaves one page of the report. */
function reports({ px, i, cx, top, bottom, newest }: Mark) {
  const y = top + 3 + (i % 3) * 2;
  px.rect(cx - 4, y, 9, 11, CREAM);
  px.rect(cx - 2, y + 2, 5, 1, newest ? YELLOW : INK);
  for (let k = 0; k < 3; k++) px.rect(cx - 2, y + 4 + k * 2, 3 + Math.round(hash(i * 5 + k, 3) * 2), 1, INK);
  if (newest) px.rect(cx - 4, y, 9, 1, YELLOW);
  stem(px, cx, y + 12, bottom + 2);
}

/** Lifecycle: each step hands on to the next, and a line carries the last one back to the first. */
function lifecycle({ px, i, n, cx, gap, top, bottom, seconds }: Mark) {
  const y = bottom - 6;
  outline(px, cx - 4, y, 9, 9, CREAM);
  px.rect(cx - 2, y + 2, 5, 5, CREAM);
  if (i > 0) for (let x = cx - gap + 6; x < cx - 5; x += 2) px.set(x, y + 4, CREAM);
  if (i < n - 1) return;
  const x0 = cx - (n - 1) * gap;
  for (let x = x0; x <= cx; x += 2) px.set(x, top + 2, CREAM);
  stem(px, cx, top + 2, y - 1);
  stem(px, x0, top + 2, y - 1);
  const at = cx - Math.round(((seconds * 0.4) % 1) * (cx - x0));
  px.rect(at - 2, top, 5, 5, YELLOW);
}

const MARKS: Record<SceneKind, (m: Mark) => void> = { trace, cost, tools, models, failures, evaluation, control, reports, lifecycle };

/**
 * One run of an agent on the page grid, drawn for one product feature. The robot walks the run a
 * stone at a time, and each stone it reaches leaves that feature's mark in the sky above it: a
 * bar of the waterfall, a stack of spend, a tick. One mark is yellow: the step the feature finds.
 */
export function FeatureScene({ kind, className = "" }: { kind: SceneKind; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const x = useRef<number | null>(null);
  const last = useRef(0);
  // A broken run stops at the step that broke.
  const steps = kind === "failures" ? HOT + 1 : STONES;

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const dt = Math.min(0.1, Math.max(0, seconds - last.current));
      last.current = seconds;
      const period = steps * STEP + HOLD;
      const lit = calm ? steps : Math.min(steps, Math.floor((seconds % period) / STEP));
      const gy = px.h - 3;
      const gap = px.w / STONES;
      const stoneX = (i: number) => Math.round((i + 0.5) * gap);
      // At the broken step the robot stops just short of it.
      const short = kind === "failures" && lit === steps;
      const goal = lit === 0 ? -8 : short ? stoneX(HOT - 1) + 5 : stoneX(lit - 1);
      if (x.current === null || calm || (lit === 0 && x.current > goal)) x.current = goal;
      const moving = Math.abs(goal - x.current) > 0.5;
      if (moving) x.current += Math.sign(goal - x.current) * Math.min(Math.abs(goal - x.current), Math.max(60, px.w / 2.5) * dt);
      const rx = Math.round(x.current);

      px.clear(INK);
      // A thin scatter of stars, never where the marks are drawn densest.
      for (let k = 0; k < Math.round(px.w / 9); k++) px.set(Math.floor(hash(k, 11) * px.w), Math.floor(hash(k, 29) * (gy - 8)), CREAM);
      px.rect(0, gy, px.w, 1, CREAM);
      px.dither(0, gy + 1, px.w, px.h - gy - 1, 0.12, CREAM);
      const top = 2;
      const bottom = gy - 21;
      if (kind === "control") {
        const ceiling = top + Math.round((gy - 3 - top) * CEILING);
        for (let cx = 0; cx < px.w; cx += 4) px.rect(cx, ceiling, 2, 1, CREAM);
      }
      for (let i = 0; i < STONES; i++) {
        const cx = stoneX(i);
        const broken = kind === "failures" && i === HOT;
        const on = broken ? short && !moving : i < lit && rx >= cx - 1;
        px.rect(cx - 5, gy - 3, 11, 3, INK);
        if (on && !broken) px.rect(cx - 5, gy - 3, 11, 3, CREAM);
        else outline(px, cx - 5, gy - 3, 11, 3, broken && on ? YELLOW : CREAM);
        if (broken) px.rect(cx - 1, gy - 3, 2, 3, INK);
        if (on) MARKS[kind]({ px, i, n: STONES, cx, gap: Math.round(gap), top, bottom, ground: gy - 3, newest: i === lit - 1 && !moving, robot: rx, seconds });
      }
      if (rx > -6) robotInFront(px, rx, gy - 3, moving ? Math.floor(seconds * 8) : 0, short && !moving, true, { solid: true });
    },
    { still: calm, redraw: kind },
  );

  return (
    <div className={className} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
