// The three small scenes above the "is this for me" columns, on cream, all standing on the row
// just above the table's top rule. Plain logs: a tall stack of identical lines with nothing
// marked. Uncoil: the run's step row with its last step failed and the cause marked, the only
// yellow in the strip, with the robot beside it when there is room. A full suite: a wall of
// many small panels. The frame on the Uncoil row reads back from the failed step to the cause.

import { CREAM, INK, RED, YELLOW, type Px } from "./pixels.ts";
import { robotInFront } from "./hero-art.ts";
import { BOND, FOOT, STEP, scanFrame, type FitLayout } from "./fit-layout.ts";

/** One line of a log, repeated unchanged on every line: runs of cells with a one-cell gap between. */
const LOG_LINE = [4, 3, 5, 2, 3];

export function drawFit(px: Px, l: FitLayout, t: number) {
  px.clear(CREAM);

  // Plain logs: every line the same, none marked.
  for (const y of l.logs.lines) {
    let x = l.logs.x;
    for (const run of LOG_LINE) {
      px.rect(x, y, Math.min(run, l.logs.x + l.logs.w - x), 1, INK);
      x += run + 1;
      if (x >= l.logs.x + l.logs.w) break;
    }
  }

  // Uncoil: the run's steps on a rope, the last one failed, the cause found.
  const { n, xs, marked, plateTop } = l.steps;
  const { at, found } = scanFrame(l, t);
  const mid = plateTop + (STEP.plate >> 1);
  px.rect(xs[0] + STEP.plate, mid, xs[n - 1] - xs[0] - STEP.plate, 1, INK);
  xs.forEach((x, i) => {
    px.rect(x + (STEP.plate >> 1), plateTop + STEP.plate, 1, STEP.post, INK);
    px.rect(x, plateTop, STEP.plate, STEP.plate, INK);
    px.rect(x + 1, plateTop + 1, STEP.plate - 2, STEP.plate - 2, i === n - 1 ? RED : i === marked && found ? YELLOW : CREAM);
  });
  // The scan frame: yellow corner brackets one cell off the step it has reached, close enough that they never reach the next plate.
  const fx = xs[at];
  const [x0, y0, x1, y1] = [fx - 1, plateTop - 1, fx + STEP.plate, plateTop + STEP.plate];
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]] as const)
    for (let k = 0; k < 3; k++) {
      px.set(cx + sx * k, cy, YELLOW);
      px.set(cx, cy + sy * k, YELLOW);
    }
  if (l.robot) robotInFront(px, l.robot.x, FOOT + 1, 0, false, false, { swap: true, solid: true });

  // A full suite: a wall of small panels laid like bricks.
  const { x, tilesAcross, tilesUp } = l.wall;
  for (let r = 0; r < tilesUp; r++)
    for (let c = 0; c < tilesAcross; c++) px.rect(x + (r % 2) * BOND + c * 4, FOOT - 1 - r * 3, 3, 2, INK);
}
