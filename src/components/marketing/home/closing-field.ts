/** The closing field: square cells in the logo's dissolve, dense at the bottom middle, thinning up and out. */
export const FIELD_COLS = 25;
export const FIELD_ROWS = 6;

export type Cell = { x: number; y: number; a: number; yellow: boolean; blink: number | null };

/** The same field on every visit: a small seeded random. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function fieldCells(seed = 11): Cell[] {
  const r = rng(seed);
  const cells: Cell[] = [];
  for (let y = 0; y < FIELD_ROWS; y++) {
    for (let x = 0; x < FIELD_COLS; x++) {
      const up = (y + 1) / FIELD_ROWS;
      const mid = 1 - Math.abs(x - (FIELD_COLS - 1) / 2) / (FIELD_COLS / 2);
      const lit = r() < up * up * (0.35 + 0.65 * mid);
      const a = 0.05 + r() * 0.2;
      const yellow = r() < 0.07;
      const blink = r() < 0.18 ? Math.round(r() * 60) / 10 : null;
      if (lit) cells.push({ x, y, a: Math.min(0.3, a * (0.6 + up)), yellow, blink });
    }
  }
  return cells;
}
