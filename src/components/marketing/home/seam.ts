// Pure layout for the melting seams between light and dark sections: the section above drips
// down into the one below, further the more you scroll. No DOM access, so it can be tested.
import { hash01 } from "./dissolve";

/** Columns across the band; the strip is cropped from the centre on narrow screens, so pixels stay square. */
export const SEAM_COLS = 160;
export const SEAM_ROWS = 10;

export type Drip = { x: number; len: number; drop: number | null; accent: boolean };

/**
 * One drip per column for a melt `p` from 0 (a straight edge) to 1 (fully melted). Neighbouring
 * columns share a slow wave so drips clump like wax, each column adds its own jitter, and long
 * drips shed a single droplet below their tip. Lengths are whole cells, so the melt moves in
 * pixel steps. Deterministic, so server and client render alike.
 */
export function drips(p: number, seed = 1, cols = SEAM_COLS, rows = SEAM_ROWS): Drip[] {
  const melt = Math.min(1, Math.max(0, p));
  const out: Drip[] = [];
  for (let x = 0; x < cols; x++) {
    // A soft lip along the whole edge, one or two cells, that rolls slowly across the band.
    const lip = 1 + Math.round(0.5 + 0.5 * Math.sin(x * 0.19 + seed * 1.7) * Math.sin(x * 0.047 + seed));
    // About one column in four runs: a long thin drip, longest where the wave is high.
    const runs = hash01(x * 3.1 + seed * 17) < 0.26;
    const run = runs ? (0.35 + 0.65 * hash01(x * 5.3 + seed * 3)) * (rows - 3) : 0;
    const len = Math.min(rows - 2, Math.round(melt * (lip + run)));
    const shed = runs && hash01(x * 7.7 + seed * 5) < 0.45 && len >= 3 && len <= rows - 4;
    const drop = shed ? Math.min(rows - 2, len + 1 + Math.round(melt * 2)) : null;
    out.push({ x, len, drop, accent: shed && hash01(x * 1.3 + seed) < 0.2 });
  }
  return out;
}

/**
 * A pixel staircase for a stairs seam at rise `p` (0 flat, 1 full): `steps` blocks across the band,
 * each a whole number of cells taller than the one to its left, so the colour below climbs up to
 * the right as you scroll. Returns the height of the lower colour in each block, in cells.
 */
export function stairs(p: number, steps = 8, rows = SEAM_ROWS): number[] {
  const rise = Math.min(1, Math.max(0, p));
  return Array.from({ length: steps }, (_, k) => 1 + Math.round(rise * (rows - 2) * ((k + 1) / steps)));
}

/**
 * Blinds for a scan seam at `p` (0 open, 1 closed): one horizontal bar per row of the band, the
 * fraction of that row the lower colour fills. The bottom row is always full; bars thin out going
 * up and thicken as you scroll, like scanlines closing over the page.
 */
export function blinds(p: number, rows = SEAM_ROWS): number[] {
  const shut = Math.min(1, Math.max(0, p));
  return Array.from({ length: rows }, (_, r) => (r === rows - 1 ? 1 : Math.min(1, Math.max(0, 0.15 + shut * 1.3 - ((rows - 1 - r) / rows) * 1.1))));
}

/**
 * A dissolve seam at `p` (0 straight, 1 fully dissolved), like the logo's pixel bars: which cells
 * of a `cols` × `rows` band belong to the section below. The bottom row is always solid; going up,
 * cells thin out at random, and scrolling grows the dissolve upward. Deterministic per seed.
 */
export function dissolveCells(p: number, seed = 1, cols = SEAM_COLS / 2, rows = SEAM_ROWS): boolean[][] {
  const grow = Math.min(1, Math.max(0, p));
  return Array.from({ length: rows }, (_, r) => {
    const up = (rows - 1 - r) / (rows - 1); // 0 at the bottom row, 1 at the top
    const keep = r === rows - 1 ? 1 : Math.max(0, Math.min(1, 0.2 + grow * 1.1 - up * 1.05));
    return Array.from({ length: cols }, (_, c) => hash01(c * 7.3 + r * 31.1 + seed * 13) < keep);
  });
}
