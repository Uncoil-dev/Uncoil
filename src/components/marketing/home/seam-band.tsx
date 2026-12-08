"use client";

import { useRef, useState, type CSSProperties } from "react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { SEAM_COLS, SEAM_ROWS, drips, stairs } from "./seam";
import { useCalm } from "./use-calm";

/** Melt steps: the edge grows in whole steps, so the band only redraws a few dozen times. */
const STEPS = 24;

type Rect = { x: number; y: number; w: number; h: number };

/** The cells that belong to the section below, as rects in band cells. */
function lowerShape(kind: "melt" | "stairs", p: number, seed: number): { rects: Rect[]; accents: Rect[] } {
  if (kind === "stairs") {
    const hs = stairs(p);
    const w = SEAM_COLS / hs.length;
    const top = SEAM_ROWS - hs[hs.length - 1] - 1;
    return { rects: hs.map((h, k) => ({ x: k * w, y: SEAM_ROWS - h, w: w + 0.02, h })), accents: [{ x: SEAM_COLS - w, y: top, w: 1, h: 1 }] };
  }
  // Melt: the section above hangs down in drips; everything else is the section below.
  const rects: Rect[] = [];
  const accents: Rect[] = [];
  for (const d of drips(p, seed)) {
    const below = 1 + d.len;
    if (d.drop === null) rects.push({ x: d.x, y: below, w: 1.02, h: SEAM_ROWS - below });
    else {
      const y = d.drop + 1;
      rects.push({ x: d.x, y: below, w: 1.02, h: y - below }, { x: d.x, y: y + 1, w: 1.02, h: SEAM_ROWS - y - 1 });
      if (d.accent) accents.push({ x: d.x, y, w: 1, h: 1 });
    }
  }
  return { rects, accents };
}

const svg = (rects: Rect[], fill: string) =>
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${SEAM_COLS} ${SEAM_ROWS}' preserveAspectRatio='xMidYMid slice' shape-rendering='crispEdges'><g fill='${fill}'>${rects
    .map((r) => `<rect x='${r.x}' y='${r.y}' width='${r.w}' height='${r.h}'/>`)
    .join("")}</g></svg>`;
const url = (s: string) => `url("data:image/svg+xml,${encodeURIComponent(s)}")`;

/**
 * A seam between a light and a dark section, drawn with both sections' own textures (paper grid,
 * dot field, scanlines), so the edge looks cut from the pages themselves. Two kinds, so
 * neighbouring edges differ. "melt": the section above drips down into the one below, the drips
 * lengthening as you scroll, a few droplets yellow. "stairs": the section below climbs up to the
 * right in big pixel steps as you scroll, a yellow pixel on the top step. Decorative.
 */
export function SeamBand({ from, to, seed = 1, kind = "melt" }: { from: CSSProperties; to: CSSProperties; seed?: number; kind?: "melt" | "stairs" }) {
  const ref = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 0.25"] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setStep(Math.round(v * STEPS)));
  const p = calm ? 0.85 : step / STEPS;
  const { rects, accents } = lowerShape(kind, p, seed);
  const mask = url(svg(rects, "white"));
  return (
    <div ref={ref} aria-hidden="true" className="relative -my-px h-14 w-full md:h-24">
      <span className="absolute inset-0" style={from} />
      <span className="absolute inset-0" style={{ ...to, maskImage: mask, WebkitMaskImage: mask, maskSize: "100% 100%", WebkitMaskSize: "100% 100%" }} />
      {accents.length > 0 && <span className="absolute inset-0" style={{ backgroundImage: url(svg(accents, "#f4d44d")), backgroundSize: "100% 100%" }} />}
    </div>
  );
}
