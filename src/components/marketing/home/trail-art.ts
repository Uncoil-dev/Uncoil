// The trail down the left of the "after you sign up" rows: one rope with a plate threaded on it
// at each row's numeral, and a small sprite on each plate that says what the row is: a coin for
// cost, a bell for alerts, a speech bubble for Ask AI. Each plate slides down the rope into its
// place when its row first scrolls into view.

import { CREAM, INK, YELLOW, type Px } from "./pixels.ts";
import { ICONS } from "./where-art.ts";
import { clamp01, ease } from "./math.ts";
import { TRAIL_PLATE, ropeColumn, type TrailLayout } from "./trail-layout.ts";

/** The bell, in the same 7x7 hand as the step icons. */
const BELL = ["...#...", "..###..", ".#...#.", ".#...#.", ".#...#.", "#######", "..###.."] as const;

/** One 7x7 sprite per row, in row order. */
export const TRAIL_SPRITES = [ICONS.coin, BELL, ICONS.chat] as const;

/** Seconds a plate takes to slide into place. */
export const SETTLE = 0.6;

/**
 * Draws the rail. `progress[i]` is 0 before row i has come into view and 1 once its plate has
 * settled. The rope reaches only as far down as the last plate that has begun to slide.
 */
export function drawTrail(px: Px, l: TrailLayout, progress: readonly number[]) {
  // Transparent, so the rules between the rows run on under the rail.
  px.clear(0);
  const centers = l.plates.map((p) => p.y);
  // Where each plate is now: the first drops in from above, the others slide down from the plate before.
  const at = l.plates.map((p, i) => {
    const k = ease(clamp01(progress[i]));
    const from = i === 0 ? p.y - 12 : centers[i - 1];
    return from + (p.y - from) * k;
  });
  const reach = Math.round(progress.reduce((r, v, i) => (v > 0 ? at[i] : r), -1));
  for (const c of l.rope) if (c.y <= reach) px.set(c.x, c.y, INK);
  // A short rope end above the first plate and below the last, so the trail has a start and an end.
  const mid = ropeColumn();
  if (progress[0] > 0) px.rect(mid, Math.round(at[0]) - 4 - 5, 1, 5, INK);
  if (progress[progress.length - 1] > 0) px.rect(mid, reach + 4 + 1, 1, 5, INK);

  for (let i = l.plates.length - 1; i >= 0; i--) {
    if (progress[i] <= 0) continue;
    const cy = Math.round(at[i]);
    const x = ropeColumn() - (TRAIL_PLATE >> 1);
    const y = cy - (TRAIL_PLATE >> 1);
    px.rect(x, y, TRAIL_PLATE, TRAIL_PLATE, INK);
    px.sprite(TRAIL_SPRITES[i], x + 1, y + 1, { "#": CREAM });
    // The row's one spot of yellow: the plate's top edge, lit.
    px.rect(x + 1, y, TRAIL_PLATE - 2, 1, YELLOW);
  }
}
