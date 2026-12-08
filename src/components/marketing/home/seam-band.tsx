"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { SEAM_COLS, SEAM_ROWS, seamCells } from "./seam";
import { useCalm } from "./use-calm";

/**
 * A pixel seam between a light and a dark section: the band starts as the colour above and
 * dissolves into the colour below, like the Dissolve logo. When it scrolls into view the pixels
 * sweep in from the left, and a few yellow pixels blink slowly. Decorative.
 */
export function SeamBand({ from, to, seed = 1 }: { from: string; to: string; seed?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const seen = useInView(ref, { once: true, margin: "-40px" });
  const calm = useCalm();
  const on = calm || seen;
  return (
    <svg
      ref={ref}
      aria-hidden="true"
      viewBox={`0 0 ${SEAM_COLS} ${SEAM_ROWS}`}
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      className="block h-8 w-full md:h-11"
      style={{ background: from }}
    >
      <style>{"@keyframes seam-blink{50%{opacity:0.15}}"}</style>
      {seamCells(seed).map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width={1.02}
          height={1.02}
          fill={c.accent ? "#f4d44d" : to}
          className={`transition-opacity duration-300 ${c.accent && on && !calm ? "animate-[seam-blink_3.2s_steps(2)_infinite]" : ""}`}
          style={{ opacity: on ? 1 : 0, transitionDelay: calm ? "0ms" : `${c.x * 5 + (SEAM_ROWS - c.y) * 30}ms`, animationDelay: `${(c.x % 7) * 0.4}s` }}
        />
      ))}
    </svg>
  );
}
