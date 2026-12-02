"use client";

import { useEffect, useRef } from "react";
import { CREAM, INK, YELLOW } from "@/components/marketing/home/pixels";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

type Props = {
  /** Where the robot stops, as shares of the width, left to right. */
  stops: readonly number[];
  /** Seconds the robot waits at each stop. */
  wait?: number;
  /** Light ground (ink on cream) instead of night. */
  morning?: boolean;
  /** The robot carries a yellow block over its head. */
  carry?: boolean;
  /** Told the index of the stop the robot has reached, or -1 while it walks in from the left. */
  onStop?: (i: number) => void;
  /** Leave out the dithered soil under the ground line, for a strip that sits right on a ruled box. */
  plain?: boolean;
  className?: string;
};

const SPEED = 0.35; // share of the width per second

/**
 * A thin strip of ground on the page grid. The robot walks in from the left, stops at each stop
 * (the stone there turns solid), then walks off the right edge and starts again.
 */
export function PathStrip({ stops, wait = 1.6, morning = false, carry = false, onStop, plain = false, className = "" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const report = useRef(onStop);
  const last = useRef(-2);
  useEffect(() => {
    report.current = onStop;
  });

  // The walk as one timeline: legs between stops at a fixed speed, a wait at each stop, then off the edge.
  const legs = [...stops, 1.08];
  const times: { start: number; arrive: number; leave: number }[] = [];
  let clock = 0;
  let from = -0.06;
  for (let i = 0; i < legs.length; i++) {
    const arrive = clock + Math.abs(legs[i] - from) / SPEED;
    const leave = arrive + (i < stops.length ? wait : 0.4);
    times.push({ start: clock, arrive, leave });
    clock = leave;
    from = legs[i];
  }
  const period = clock;

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const t = calm ? times[stops.length - 1].arrive + 0.01 : seconds % period;
      let share = -0.06;
      let moving = false;
      let reached = -1;
      let prev = -0.06;
      for (let i = 0; i < legs.length; i++) {
        const { start, arrive, leave } = times[i];
        if (t < start) break;
        if (t < arrive) {
          share = prev + (legs[i] - prev) * ((t - start) / (arrive - start));
          moving = true;
          break;
        }
        share = legs[i];
        if (i < stops.length) reached = i;
        if (t < leave) break;
        prev = legs[i];
      }
      if (reached !== last.current) {
        last.current = reached;
        report.current?.(reached);
      }
      const gy = px.h - 3;
      px.clear(INK);
      px.rect(0, gy, px.w, 1, CREAM);
      if (!plain) px.dither(0, gy + 1, px.w, 2, 0.15, CREAM);
      stops.forEach((s, i) => {
        const cx = Math.round(s * px.w);
        const solid = i <= reached;
        px.rect(cx - 5, gy - 3, 11, 3, solid ? (i === reached ? YELLOW : CREAM) : INK);
        if (!solid) {
          px.rect(cx - 5, gy - 3, 11, 1, CREAM);
          px.rect(cx - 5, gy - 3, 1, 3, CREAM);
          px.rect(cx + 5, gy - 3, 1, 3, CREAM);
        }
      });
      const rx = Math.round(share * px.w);
      if (rx > -8 && rx < px.w + 8) robotInFront(px, rx, gy - 3, moving ? Math.floor(seconds * 8) : 0, false, false, { solid: true, plank: carry });
      if (morning) px.swap();
    },
    { still: calm },
  );

  return (
    <div className={className} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
