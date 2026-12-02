"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { CREAM, INK } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

/** How the colour below meets the colour above. Each join on a page gets its own. */
export type SeamShape = "hills" | "steps" | "slope";

/** Height of the far colour at column `x` as a share of the strip, for a fully grown seam. */
function reach(shape: SeamShape, x: number, w: number) {
  if (shape === "steps") return (Math.floor((x / w) * 7) + 1) / 7;
  if (shape === "slope") return 1 - x / w;
  // Blocky hills: the outline changes only every four columns so it reads as pixels, not a curve.
  const c = Math.floor(x / 4) * 4;
  return 0.45 + 0.25 * Math.sin(c * 0.045) + 0.2 * Math.sin(c * 0.017 + 1.3);
}

/**
 * The join between an ink and a cream section on the page grid: solid shapes in the colour below
 * that rise into the colour above when the join scrolls into view.
 */
export function DitherSeam({ from, to, shape = "hills" }: { from: "ink" | "cream"; to: "ink" | "cream"; shape?: SeamShape }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const seen = useInView(box, { once: true, amount: 0.6 });
  const start = useRef<number | null>(null);
  const top = from === "ink" ? INK : CREAM;
  const bottom = to === "ink" ? INK : CREAM;

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      if (seen && start.current === null) start.current = seconds;
      const t = calm ? 9 : start.current === null ? 0 : seconds - start.current;
      px.clear(top);
      for (let x = 0; x < px.w; x++) {
        // Steps and the slope rise left to right; hills rise together.
        const delay = shape === "hills" ? 0 : (x / px.w) * 0.5;
        const p = Math.max(0, Math.min(1, (t - delay) / 0.7));
        const h = Math.round(reach(shape, x, px.w) * px.h * (1 - (1 - p) ** 3));
        if (h > 0) px.rect(x, px.h - h, 1, h, bottom);
      }
    },
    { still: calm, redraw: String(seen) },
  );

  return (
    <div ref={box} className={`h-12 md:h-16 ${from === "ink" ? "bg-[#090909]" : "bg-[#eceae3]"}`} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
