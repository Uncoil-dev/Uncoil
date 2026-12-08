"use client";

import { useRef, useState, type CSSProperties } from "react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { SEAM_COLS, SEAM_ROWS, blinds, dissolveCells, drips, stairs } from "./seam";
import { useCalm } from "./use-calm";

/** Melt steps: the edge grows in whole steps, so the band only redraws a few dozen times. */
const STEPS = 24;

type Rect = { x: number; y: number; w: number; h: number };

/** The cells that belong to the section below, as rects in band cells. */
type Kind = "melt" | "stairs" | "scan" | "dissolve";

/**
 * Faint squares just under each step's edge, thick at the edge and thinning downward, the same
 * pixel fade the dark sections carry. Fixed per seed so they don't flicker as the steps climb.
 */
function stepDust(hs: number[], seed: number): { dust: Rect[]; gold: Rect[] } {
  let x0 = seed * 9301 + 49297;
  const r = () => ((x0 = (x0 * 16807) % 2147483647) / 2147483647);
  const w = SEAM_COLS / hs.length;
  const dust: Rect[] = [];
  const gold: Rect[] = [];
  const cw = 1.5;
  for (let c = 0; c * cw < SEAM_COLS; c++) {
    const k = Math.min(hs.length - 1, Math.floor((c * cw) / w));
    const top = SEAM_ROWS - hs[k];
    for (let y = top; y < SEAM_ROWS; y++) {
      const roll = r();
      const yellow = r() < 0.06;
      if (roll < Math.max(0, 0.32 - (y - top) * 0.035)) (yellow ? gold : dust).push({ x: c * cw, y, w: cw, h: 1 });
    }
  }
  return { dust, gold };
}

function lowerShape(kind: Kind, p: number, seed: number): { rects: Rect[]; accents: Rect[]; dust?: Rect[]; gold?: Rect[] } {
  if (kind === "dissolve") {
    // Cells two band columns wide, runs merged so the mask stays small; a few yellow cells sit on
    // the loose edge, like the logo's bars.
    const grid = dissolveCells(p, seed);
    const rects: Rect[] = [];
    const accents: Rect[] = [];
    grid.forEach((row, r) => {
      let start = -1;
      row.forEach((on, c) => {
        if (on && start < 0) start = c;
        if ((!on || c === row.length - 1) && start >= 0) {
          const end = on ? c + 1 : c;
          rects.push({ x: start * 2, y: r, w: (end - start) * 2 + 0.02, h: 1 });
          start = -1;
        }
      });
      // A lone cell with nothing under it in the next row up is on the edge: some of those go yellow.
      if (r > 0 && r < grid.length - 2) row.forEach((on, c) => on && !grid[r - 1][c] && (c * 13 + r * 7 + seed) % 23 === 0 && accents.push({ x: c * 2, y: r - 1, w: 2, h: 1 }));
    });
    return { rects, accents };
  }
  if (kind === "scan") {
    const fs = blinds(p);
    const rects = fs.map((f, r) => ({ x: 0, y: r + 1 - f, w: SEAM_COLS, h: f })).filter((r) => r.h > 0);
    // A short yellow tick rides the thinnest bar that shows, on the right, like a playhead.
    const thin = fs.findIndex((f) => f > 0.15);
    if (thin < 0) return { rects, accents: [] };
    const h = fs[thin];
    return { rects, accents: [{ x: SEAM_COLS - 22, y: thin + 1 - h, w: 6, h }] };
  }
  if (kind === "stairs") {
    const hs = stairs(p);
    const w = SEAM_COLS / hs.length;
    const top = SEAM_ROWS - hs[hs.length - 1] - 1;
    return { rects: hs.map((h, k) => ({ x: k * w, y: SEAM_ROWS - h, w: w + 0.02, h })), accents: [{ x: SEAM_COLS - w, y: top, w: 1, h: 1 }], ...stepDust(hs, seed) };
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
/** A drafting grid (centered at the top) is lined up with the page; other grounds are left alone. */
const onPage = (s: CSSProperties) => (s.backgroundPosition === "center top" ? "" : undefined);

const url = (s: string) => `url("data:image/svg+xml,${encodeURIComponent(s)}")`;

/**
 * A seam between a light and a dark section, drawn with both sections' own textures (paper grid,
 * dot field, scanlines), so the edge looks cut from the pages themselves. Several kinds, so
 * neighbouring edges differ. "melt": the section above drips down into the one below, the drips
 * lengthening as you scroll, a few droplets yellow. "stairs": the section below climbs up to the
 * right in big pixel steps as you scroll, a yellow pixel on the top step. "scan": the section below
 * closes over the one above in horizontal bars, like scanlines, a yellow tick on the top bar.
 * "dissolve": the section below rises into the one above in loose pixels, like the logo's bars. Decorative.
 */
export function SeamBand({ from, to, seed = 1, kind = "melt" }: { from: CSSProperties; to: CSSProperties; seed?: number; kind?: Kind }) {
  const ref = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 0.25"] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setStep(Math.round(v * STEPS)));
  const p = calm ? 0.85 : step / STEPS;
  const { rects, accents, dust, gold } = lowerShape(kind, p, seed);
  const mask = url(svg(rects, "white"));
  return (
    <div ref={ref} aria-hidden="true" className={`relative -my-px w-full ${kind === "stairs" ? "h-20 md:h-36" : "h-14 md:h-24"}`}>
      <span className="absolute inset-0" data-doc-grid={onPage(from)} style={from} />
      <span className="absolute inset-0" data-doc-grid={onPage(to)} style={{ ...to, maskImage: mask, WebkitMaskImage: mask, maskSize: "100% 100%", WebkitMaskSize: "100% 100%" }} />
      {dust && dust.length > 0 && <span className="absolute inset-0" style={{ backgroundImage: url(svg(dust, "rgba(236,234,227,0.06)")), backgroundSize: "100% 100%" }} />}
      {gold && gold.length > 0 && <span className="absolute inset-0" style={{ backgroundImage: url(svg(gold, "rgba(244,212,77,0.5)")), backgroundSize: "100% 100%" }} />}
      {accents.length > 0 && <span className="absolute inset-0" style={{ backgroundImage: url(svg(accents, "#f4d44d")), backgroundSize: "100% 100%" }} />}
    </div>
  );
}
