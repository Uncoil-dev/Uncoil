// Layout for the trail down the left of the "after you sign up" rows, in page cells: one rope
// with a plate threaded on it at each row's numeral. Pure, so the drawing and the tests share it.

/** A row's plate: 9x9 cells, a one-cell rim and a 7x7 icon. */
export const TRAIL_PLATE = 9;
/** Width of the rail the trail lives in, in cells: just the plate. */
export const RAIL = TRAIL_PLATE;

export type TrailLayout = {
  /** Plate centre columns and rows, one per row of the section. */
  plates: { x: number; y: number }[];
  /** The rope from the first plate to the last as one cell per row, top to bottom. */
  rope: { x: number; y: number }[];
};

const MID = RAIL >> 1;

/** The rope's column: the middle of the rail, the same on every row. */
export const ropeColumn = () => MID;

/** `centers` are the rows (in cells, from the top of the trail) where each row's numeral is centred. */
export function trailLayout(centers: readonly number[]): TrailLayout {
  const first = centers[0];
  const last = centers[centers.length - 1];
  const rope = [];
  for (let y = first; y <= last; y++) rope.push({ x: ropeColumn(), y });
  return { plates: centers.map((y) => ({ x: MID, y })), rope };
}
