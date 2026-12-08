"use client";

import { useRef, useState } from "react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { SEAM_COLS, SEAM_ROWS, drips } from "./seam";
import { useCalm } from "./use-calm";

/** Melt steps: the drips grow in whole steps, so the band only redraws a few dozen times. */
const STEPS = 24;

/**
 * A melting seam between a light and a dark section: the section above drips down into the one
 * below, in square pixels, and the drips lengthen as the seam scrolls up the screen. A few
 * droplets are yellow. Decorative.
 */
export function SeamBand({ from, to, seed = 1 }: { from: string; to: string; seed?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const calm = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 0.25"] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setStep(Math.round(v * STEPS)));
  const melt = calm ? 0.85 : step / STEPS;
  return (
    <svg
      ref={ref}
      aria-hidden="true"
      viewBox={`0 0 ${SEAM_COLS} ${SEAM_ROWS}`}
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      className="-my-px block h-14 w-full md:h-24"
      style={{ background: to }}
    >
      <rect x={0} y={0} width={SEAM_COLS} height={1} fill={from} />
      {drips(melt, seed).map((d) => (
        <g key={d.x}>
          {d.len > 0 && <rect x={d.x} y={1} width={1.02} height={d.len} fill={from} />}
          {d.drop !== null && <rect x={d.x} y={d.drop + 1} width={1.02} height={1} fill={d.accent ? "#f4d44d" : from} />}
        </g>
      ))}
    </svg>
  );
}
