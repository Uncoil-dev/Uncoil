"use client";

import { useCalm } from "../use-calm";
import { DASHES } from "../paper";

/**
 * The ground of the dark sections: the same dash rows as the proof strip and the step-6 panel, so
 * every dark part of the page reads as one surface. The seam into the 2 a.m. section uses it too.
 */
export const DOTS = DASHES;

function rand(seed: number) { let x = seed; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; }

type Edges = "both" | "top" | "bottom";

const BAND_COLS = 200, BAND_ROWS = 10, CELL = 12;

/** The squares of one fade band, thick at the outer edge and thinning inward, the same on every visit. */
export function bandCells(at: "top" | "bottom", seed: number) {
  const r = rand(seed);
  const cells: { x: number; y: number; yl: boolean }[] = [];
  for (let y = 0; y < BAND_ROWS; y++) for (let x = 0; x < BAND_COLS; x++) {
    const d = at === "top" ? y : BAND_ROWS - 1 - y;
    if (r() < Math.max(0, 0.32 - d * 0.035)) cells.push({ x, y, yl: r() < 0.06 });
  }
  return cells;
}

/** One band of squares, drawn at a fixed pixel size so the squares stay square. */
function Band({ at, seed }: { at: "top" | "bottom"; seed: number }) {
  const cells = bandCells(at, seed);
  const w = BAND_COLS * CELL, h = BAND_ROWS * CELL;
  return (
    <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${at === "top" ? "top-0" : "bottom-0"}`}>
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

const PATHS = [
  "M -20 180 H 260 L 300 220 H 620 L 660 140 H 1000 L 1040 260 H 1480",
  "M -20 520 H 180 L 220 460 H 540 L 580 600 H 900 L 940 520 H 1480",
  "M 300 220 V 460",
  "M 1040 260 V 520",
];
const NODES = [[260, 180], [620, 220], [1000, 140], [180, 520], [540, 460], [900, 600], [300, 340], [1040, 400]];

/** Trace paths: faint dashed lines with step nodes, and a yellow dot travelling one path now and then. Still for visitors who ask for less motion. */
function Trace() {
  const calm = useCalm();
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" viewBox="0 0 1440 720">
      {PATHS.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(236,234,227,0.1)" strokeWidth={1.5} strokeDasharray="6 6" />)}
      {NODES.map(([x, y], i) => <rect key={i} x={x - 5} y={y - 5} width={10} height={10} fill="#090909" stroke="rgba(236,234,227,0.22)" strokeWidth={1.5} />)}
      {!calm && (
        <>
          <rect width={8} height={8} x={-4} y={-4} fill="#f4d44d">
            <animateMotion dur="9s" repeatCount="indefinite" path={PATHS[0]} />
          </rect>
          <rect width={8} height={8} x={-4} y={-4} fill="#f4d44d" opacity={0.7}>
            <animateMotion dur="11s" begin="4s" repeatCount="indefinite" path={PATHS[1]} />
          </rect>
        </>
      )}
    </svg>
  );
}

/** The ground of a dark section: a pixel fade at its outer edges and faint trace paths across it. */
export function DarkField({ edges = "both" }: { edges?: Edges }) {
  return (
    <>
      <Fade edges={edges} />
      <Trace />
    </>
  );
}
