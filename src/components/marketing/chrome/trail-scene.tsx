"use client";

import { useRef } from "react";
import { YELLOW, flag, pines, type Scene } from "@/components/marketing/home/pixels";
import { groundArt, robotInFront } from "@/components/marketing/home/hero-art";
import { landscapeUnder } from "@/components/marketing/home/sky";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

type Props = {
  className?: string;
  /** Where the robot should walk to, as a share of the width. Leave out with `loop` for an endless walk. */
  target?: number;
  loop?: boolean;
  /** Draw the scene by day: ink on cream, like the closing scene of the homepage. */
  morning?: boolean;
  robot?: boolean;
  /** A flag at this share of the width; it goes up when the robot has passed it. */
  flagAt?: number;
  stars?: number;
  relief?: number;
  /** Draw once and hold: no walking robot, no twinkling sky. */
  still?: boolean;
};

/**
 * A strip of the homepage's world on the same pixel grid: night sky, two ridges, pines and the
 * stepping-stone path. The robot walks the path and the stones it has crossed turn yellow.
 */
export function TrailScene({ className = "", target, loop = false, morning = false, robot = true, flagAt, stars = 60, relief = 0.55, still = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm() || still;
  const pos = useRef<number | null>(null);
  const last = useRef(0);

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const dt = Math.min(0.1, Math.max(0, seconds - last.current));
      last.current = seconds;
      const groundY = px.h - Math.min(10, Math.round(px.h * 0.3));
      const goal = Math.round((target ?? 0.5) * px.w);
      let rx: number;
      let moving: boolean;
      if (loop && !calm) {
        rx = Math.round(((seconds * 11) % (px.w + 30)) - 15);
        moving = true;
      } else {
        const from = pos.current ?? goal;
        const step = Math.max(70, Math.abs(goal - from) * 3.5) * dt;
        rx = Math.abs(goal - from) <= step || calm ? goal : from + Math.sign(goal - from) * step;
        moving = rx !== goal;
        pos.current = rx;
        rx = Math.round(rx);
      }
      const s: Scene = { px, cam: 0, groundY, t: seconds };
      landscapeUnder(s, 0.8, relief, [], { stars, sun: -1, bands: 0 });
      const flagX = flagAt === undefined ? -1 : Math.round(flagAt * px.w);
      pines(s, flagX < 0 ? [] : [[flagX - 8, flagX + 16]], 1);
      groundArt(s, [], (wx) => (robot && wx < rx + 4 ? YELLOW : undefined));
      if (flagX >= 0) flag(px, flagX, groundY - 3, !robot || rx > flagX - 6 ? 1 : 0);
      if (robot) robotInFront(px, rx, groundY - 3, moving ? Math.floor(seconds * 8) : 0, false, false, { solid: true });
      if (morning) px.swap();
    },
    { still: calm, redraw: `${target}:${morning}` },
  );

  return (
    <div className={`overflow-hidden ${morning ? "bg-[#eceae3]" : "bg-[#090909]"} ${className}`} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
