// Pure layout for the pixel seams between light and dark sections: the band starts as the colour
// above and dissolves, pixel by pixel, into the colour below. No DOM access, so it can be tested.
import { hash01 } from "./dissolve";

export type SeamCell = { x: number; y: number; accent: boolean };

/** Columns across the band; the strip is cropped from the centre on narrow screens, so pixels stay square. */
export const SEAM_COLS = 160;
export const SEAM_ROWS = 5;

/**
 * Cells filled with the lower colour. Each row is denser than the one above it, with a ragged
 * per-column offset so the edge reads as a dissolve, not stripes. A few unfilled cells near the
 * middle turn into yellow accent pixels. Deterministic, so server and client render alike.
 */
export function seamCells(seed = 1, cols = SEAM_COLS, rows = SEAM_ROWS): SeamCell[] {
  const out: SeamCell[] = [];
  for (let x = 0; x < cols; x++) {
    const lift = (hash01(x * 0.37 + seed * 11) - 0.5) * 0.45;
    for (let y = 0; y < rows; y++) {
      const tone = (y + 0.5) / rows + lift;
      const roll = hash01(x * 31.7 + y * 7.3 + seed * 101);
      if (roll < tone) out.push({ x, y, accent: false });
      else if (y > 0 && y < rows - 1 && hash01(x * 13.1 + y * 3.7 + seed) < 0.025) out.push({ x, y, accent: true });
    }
  }
  return out;
}
