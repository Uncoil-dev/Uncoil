// Timing and layout for the region step's pixel path. Pure functions only, so the canvas, the
// labels under it and the tests share one story.

import { clamp01, ease } from "@/components/marketing/home/math";

/**
 * Where each region stands along the path, as fractions of the scene width: the open region first,
 * where the robot stops, then the regions still to come spread out ahead of it.
 */
export function regionFractions(count: number) {
  if (count <= 1) return [0.3];
  const ahead = Array.from({ length: count - 1 }, (_, i) => 0.42 + (0.5 * i) / Math.max(1, count - 2));
  return [0.24, ...ahead];
}

/**
 * Left edge of each region's marker in cells. Evenly spaced rather than snapped to the path's
 * stones, so the names under them never crowd on a narrow scene.
 */
export function regionStones(width: number, count: number) {
  return regionFractions(count).map((f) => Math.round(width * f - 5.5));
}

export const WALK = 2.2;
export const RAISE = 0.8;

/** The robot walks in to the open region, then its flag goes up. Plays once; still shows the end. */
export function regionBeat(seconds: number, still: boolean) {
  if (still) return { walk: 1, flag: 1, walking: false };
  const walk = ease(clamp01(seconds / WALK));
  return { walk, flag: clamp01((seconds - WALK) / RAISE), walking: walk > 0 && walk < 1 };
}
