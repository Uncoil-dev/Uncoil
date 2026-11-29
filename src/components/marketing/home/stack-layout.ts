// Layout for the strip under the stack tabs, in page cells: six plates threaded on one cable that
// ends in a numbered board. Pure, so the drawing and the tests share it.

import { BOARD } from "./where-layout.ts";

/** A stack's plate: 7x7 cells, a one-cell rim and a 3x3 glyph in the middle. */
export const STACK_PLATE = 7;
/** Rows the strip needs: the board is the tallest piece, with a margin row above and below. */
export const STACK_ROWS = 11;

export type StackLayout = {
  cols: number;
  rows: number;
  /** The row the cable runs along: the centre row of every plate and of the board. */
  ropeY: number;
  /** Plate centres, left to right, one per stack in tab order. */
  centers: number[];
  board: { x: number; y: number; w: number; h: number };
};

/** Plates spread evenly from the left edge to a short stretch of cable before the board at the right edge. */
export function stackLayout(cols: number): StackLayout {
  const ropeY = STACK_ROWS >> 1;
  const board = { x: cols - 1 - BOARD.w, y: ropeY - (BOARD.h >> 1), w: BOARD.w, h: BOARD.h };
  const first = 1 + (STACK_PLATE >> 1);
  const last = board.x - 3 - (STACK_PLATE >> 1) - 1;
  const centers = Array.from({ length: 6 }, (_, i) => Math.round(first + (i * (last - first)) / 5));
  return { cols, rows: STACK_ROWS, ropeY, centers, board };
}

/** Seconds a pulse takes from a plate to the board, and how long the board stays lit after it arrives. */
export const PULSE = { travel: 0.7, glow: 0.45 } as const;

/** Where the pulse head is, in cells along the cable, `t` seconds after a tab changed; null once it is done. */
export function pulseAt(l: StackLayout, sel: number, t: number): number | null {
  if (t < 0 || t > PULSE.travel) return null;
  const from = l.centers[sel];
  return Math.round(from + ((l.board.x - from) * t) / PULSE.travel);
}
