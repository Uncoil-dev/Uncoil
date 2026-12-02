"use client";

import { useRef } from "react";
import { robotInFront } from "@/components/marketing/home/hero-art";
import { hash } from "@/components/marketing/home/math";
import { CREAM, INK, YELLOW } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

const HOLD = 5; // seconds the finished shelf stays up

/**
 * The blog as a bookshelf on the page grid: one book per article, taller for a longer read, the
 * newest at the right end of the top shelf. The robot carries the newest one in and it goes up on the shelf in yellow.
 */
export function ShelfScene({ minutes, className = "" }: { minutes: readonly number[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const lo = Math.min(...minutes);
  const hi = Math.max(...minutes, lo + 1);

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const gy = px.h - 3;
      const shelf = gy - 25;
      const tall = (k: number) => Math.min(shelf - 3, 8 + Math.round(((minutes[k % minutes.length] - lo) / (hi - lo)) * 13));
      const wide = (k: number) => 4 + Math.floor(hash(k, 7) * 4);
      const newestX = px.w - 9 - wide(0);
      const goal = newestX + Math.floor(wide(0) / 2);
      const speed = Math.max(24, px.w / 5);
      const walk = (goal + 8) / speed;
      const t = calm ? walk + 1 : seconds % (walk + HOLD + 1.2);
      const arrived = t >= walk;
      const leaving = t >= walk + HOLD;
      const rx = Math.round(leaving ? goal + (t - walk - HOLD) * speed : Math.min(goal, -8 + t * speed));

      px.clear(INK);
      px.rect(0, shelf, px.w, 1, CREAM);
      px.rect(0, gy, px.w, 1, CREAM);

      // Books fill the shelf from the right, newest first; here and there one is missing.
      let x = newestX;
      for (let k = 0; x > 2; k++) {
        const w = wide(k);
        const h = tall(k);
        if (k === 0) {
          const up = arrived ? Math.min(1, (t - walk) / 0.4) : 0;
          const grown = Math.round(h * (1 - (1 - up) ** 3));
          px.rect(x, shelf - grown, w, grown, YELLOW);
          if (grown > 6) px.rect(x, shelf - grown + 2, w, 1, INK);
        } else {
          const kind = hash(k, 13);
          px.rect(x, shelf - h, w, h, CREAM);
          if (kind > 0.5) px.rect(x + 1, shelf - h + 1, w - 2, h - 1, INK);
          if (kind > 0.8) px.dither(x + 1, shelf - h + 1, w - 2, h - 1, 0.5, CREAM);
          if (kind <= 0.5 && h > 8) px.rect(x, shelf - h + 2, w, 1, INK);
        }
        x -= wide(k + 1) + (hash(k, 19) < 0.14 ? 5 : 1);
      }
      if (rx > -8 && rx < px.w + 8) robotInFront(px, rx, gy, !arrived || leaving ? Math.floor(seconds * 8) : 0, false, false, { solid: true, plank: !arrived });
    },
    { still: calm, redraw: minutes.join() },
  );

  return (
    <div className={className} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
