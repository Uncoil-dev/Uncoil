"use client";

import { DASHES } from "../paper";

/**
 * The ground of the dark sections: the same dash rows as the proof strip and the step-6 panel, so
 * every dark part of the page reads as one surface. The seam into the 2 a.m. section uses it too.
 */
export const DOTS = DASHES;

function rand(seed: number) { let x = seed; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; }

type Edges = "both" | "top" | "bottom";

const BAND_COLS = 200, BAND_ROWS = 16, CELL = 12;

/**
 * The squares of one fade band, thick at the outer edge and thinning inward, the same on every visit.
 * Each column reaches its own depth, wandering up and down, so the inner edge is ragged, never a straight line.
 */
export function bandCells(at: "top" | "bottom" | "mid", seed: number, rows = BAND_ROWS) {
  const r = rand(seed);
  const reach: number[] = [];
  let walk = 0.7;
  for (let x = 0; x < BAND_COLS; x++) {
    walk = Math.min(1, Math.max(0.3, walk + (r() - 0.5) * 0.35));
    reach.push(rows * walk);
  }
  const cells: { x: number; y: number; yl: boolean }[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < BAND_COLS; x++) {
    // "mid" is thickest along its middle row and thins both ways, for a band laid across a join.
    const d = at === "top" ? y : at === "bottom" ? rows - 1 - y : Math.abs(y - (rows - 1) / 2) * 2;
    const left = 1 - d / reach[x];
    if (left > 0 && r() < 0.34 * left) cells.push({ x, y, yl: r() < 0.06 });
  }
  return cells;
}

/** One band of squares, drawn at a fixed pixel size so the squares stay square. */
export function Band({ at, seed, rows = BAND_ROWS }: { at: "top" | "bottom" | "mid"; seed: number; rows?: number }) {
  const cells = bandCells(at, seed, rows);
  const w = BAND_COLS * CELL, h = rows * CELL;
  return (
    <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${at === "bottom" ? "bottom-0" : "top-0"}`}>
      {cells.map((c, i) => <rect key={i} x={c.x * CELL} y={c.y * CELL} width={CELL} height={CELL} fill={c.yl ? "rgba(244,212,77,0.5)" : "rgba(236,234,227,0.06)"} />)}
    </svg>
  );
}

/** Pixel dissolve fade: squares thick at the section's edges, thinning toward the middle. Where two dark parts meet, only the outer edges get a band. */
function Fade({ edges = "both" }: { edges?: Edges }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {edges !== "bottom" && <Band at="top" seed={7} />}
      {edges !== "top" && <Band at="bottom" seed={11} />}
    </span>
  );
}

/** The ground of a dark section: a pixel fade at its outer edges, thinning toward the middle. */
export function DarkField({ edges = "both" }: { edges?: Edges }) {
  return <Fade edges={edges} />;
}
