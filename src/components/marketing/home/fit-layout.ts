// Layout for the three small scenes above the "is this for me" columns, in page cells. Each scene
// stands on the same row, the one just above the table's top rule. Pure, so the drawing and the
// tests share it.

/** Rows of the strip. Everything stands with its feet on the last row, right above the rule below. */
export const FIT_ROWS = 16;
export const FOOT = FIT_ROWS - 1;
/** The robot is drawn with its feet one row above the `groundY` it is given. */
export const ROBOT = { w: 10, h: 13 } as const;

export type FitLayout = {
  cols: number;
  /** Each scene's room: the column's span less the margin that lines it up with the table's text. */
  rooms: { x0: number; x1: number }[];
  logs: { x: number; w: number; lines: number[] };
  steps: { n: number; xs: number[]; marked: number; plateTop: number };
  wall: { x: number; tilesAcross: number; tilesUp: number };
  robot: { x: number } | null;
};

/** Every other row of the wall is shifted this many cells, like bricks. */
export const BOND = 2;

/** A step's plate in the small scene: 5x5 on a two-cell post, steps seven cells apart. */
export const STEP = { plate: 5, post: 2, pitch: 7 } as const;

/** The page cell is 4 on phones, where the three scenes share the width, and 5 or 6 elsewhere. */
export const roomMargin = (cell: number) => (cell <= 4 ? 2 : Math.round(20 / cell));

export function fitLayout(cols: number, cell: number): FitLayout {
  const m = roomMargin(cell);
  const edges = [0, Math.round(cols / 3), Math.round((cols * 2) / 3), cols];
  const rooms = [0, 1, 2].map((i) => ({ x0: edges[i] + m, x1: edges[i + 1] - m }));
  const [a, b, c] = rooms;

  const logs = { x: a.x0, w: Math.min(a.x1 - a.x0, 21), lines: Array.from({ length: 8 }, (_, k) => FOOT - 2 * k) };

  const n = Math.max(3, Math.min(6, Math.floor((b.x1 - b.x0 - STEP.plate) / STEP.pitch) + 1));
  const marked = Math.min(3, n - 3);
  const xs = Array.from({ length: n }, (_, i) => b.x0 + i * STEP.pitch);
  const steps = { n, xs, marked, plateTop: FOOT - STEP.post - STEP.plate + 1 };
  const stepsEnd = xs[n - 1] + STEP.plate;
  // The robot stands by the step row when the room is wide enough for both.
  const robot = b.x1 - stepsEnd >= ROBOT.w + 3 ? { x: stepsEnd + 3 + (ROBOT.w >> 1) } : null;

  const tilesAcross = Math.max(3, Math.min(9, Math.floor((c.x1 - c.x0 - 2 + 1) / 4)));
  const wall = { x: c.x0, tilesAcross, tilesUp: 5 };
  return { cols, rooms, logs, steps, wall, robot };
}

/** Seconds the scan frame rests on each step on its way back to the marked one. */
export const SCAN_STEP = 0.3;

/** Which step the frame is on `t` seconds after the scene came into view, and whether it has found the marked one. */
export function scanFrame(l: FitLayout, t: number) {
  const { n, marked } = l.steps;
  const hops = Math.max(0, Math.floor(t / SCAN_STEP));
  const at = Math.max(marked, n - 1 - hops);
  return { at, found: at === marked };
}

