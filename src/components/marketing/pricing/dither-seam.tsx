"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { CREAM, INK } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

/**
 * The join between an ink and a cream section: an ordered-dither ramp on the page grid. It starts
 * as the colour above and the ramp grows down into it when the join scrolls into view.
 */
export function DitherSeam({ from, to }: { from: "ink" | "cream"; to: "ink" | "cream" }) {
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
      const p = calm ? 1 : start.current === null ? 0 : Math.min(1, (seconds - start.current) / 0.9);
      const grown = 1 - (1 - p) ** 3;
      px.clear(top);
      for (let y = 0; y < px.h; y++) {
        // Share of the far colour on this row; rows fill from the bottom as the ramp grows.
        const d = Math.max(0, Math.min(1, ((y + 1) / px.h) * 1.15 - (1 - grown) * 1.15));
        if (d > 0) px.dither(0, y, px.w, 1, d, bottom);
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
