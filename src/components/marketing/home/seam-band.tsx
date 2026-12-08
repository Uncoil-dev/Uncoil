"use client";

import { useRef, useState } from "react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { SEAM_COLS, SEAM_ROWS, drips, stairs } from "./seam";
import { useCalm } from "./use-calm";

/** Melt steps: the drips grow in whole steps, so the band only redraws a few dozen times. */
const STEPS = 24;

/**
 * A seam between a light and a dark section, in one of two kinds so neighbouring edges differ.
 * "melt": the section above drips down into the one below. "stairs": the colour below climbs up
 * to the right in big pixel steps, a yellow pixel on the top step.
 *
 * A melting seam between a light and a dark section: the section above drips down into the one
 * below, in square pixels, and the drips lengthen as the seam scrolls up the screen. A few
 * droplets are yellow. Decorative.
 */
export function SeamBand({ from, to, seed = 1, kind = "melt" }: { from: string; to: string; seed?: number; kind?: "melt" | "stairs" }) {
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
      style={{ background: kind === "stairs" ? from : to }}
    >
      {kind === "stairs" && <Stairs from={from} to={to} rise={melt} />}
      {kind === "melt" && <rect x={0} y={0} width={SEAM_COLS} height={1} fill={from} />}
      {kind === "melt" && drips(melt, seed).map((d) => (
        <g key={d.x}>
          {d.len > 0 && <rect x={d.x} y={1} width={1.02} height={d.len} fill={from} />}
          {d.drop !== null && <rect x={d.x} y={d.drop + 1} width={1.02} height={1} fill={d.accent ? "#f4d44d" : from} />}
        </g>
      ))}
    </svg>
  );
}

/** The stairs: eight blocks across, the colour below filling each from the bottom. */
function Stairs({ to, rise }: { from: string; to: string; rise: number }) {
  const hs = stairs(rise);
  const w = SEAM_COLS / hs.length;
  return (
    <>
      {hs.map((h, k) => (
        <rect key={k} x={k * w} y={SEAM_ROWS - h} width={w + 0.02} height={h} fill={to} />
      ))}
      <rect x={SEAM_COLS - w} y={SEAM_ROWS - hs[hs.length - 1] - 1} width={1} height={1} fill="#f4d44d" />
    </>
  );
}
