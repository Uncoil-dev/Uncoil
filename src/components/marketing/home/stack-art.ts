// The strip under the stack tabs: six plates, one per stack, threaded on one cable that ends in a
// numbered board. The plate of the selected tab is yellow; when the tab changes a pulse runs
// along the cable from that plate into the board, which lights as it arrives.

import { CREAM, INK, YELLOW, type Px } from "./pixels.ts";
import { board } from "./steps-art.ts";
import { PULSE, STACK_PLATE, pulseAt, type StackLayout } from "./stack-layout.ts";

/** 3x3 glyphs, one per stack in tab order: a ring, an A, a chain rung, a triangle, a crew of dots, a fork. */
export const STACK_GLYPHS = [
  ["###", "#.#", "###"],
  [".#.", "###", "#.#"],
  ["#.#", "###", "#.#"],
  ["..#", ".##", "###"],
  ["#.#", ".#.", "#.#"],
  ["#.#", ".#.", ".#."],
] as const;

/**
 * Draws the strip on a cream ground. `since` is the seconds since the selected tab changed, or a
 * negative number when no pulse is running.
 */
export function drawStack(px: Px, l: StackLayout, sel: number, since: number) {
  px.clear(CREAM);
  px.rect(l.centers[0], l.ropeY, l.board.x - l.centers[0], 1, INK);

  // The pulse runs behind the plates it passes, so it appears to travel through them.
  const head = pulseAt(l, sel, since);
  if (head !== null) {
    px.rect(head - 3, l.ropeY - 2, 6, 5, INK);
    px.rect(head - 2, l.ropeY - 1, 4, 3, YELLOW);
  }

  l.centers.forEach((cx, i) => {
    const x = cx - (STACK_PLATE >> 1);
    const y = l.ropeY - (STACK_PLATE >> 1);
    px.rect(x, y, STACK_PLATE, STACK_PLATE, INK);
    px.rect(x + 1, y + 1, STACK_PLATE - 2, STACK_PLATE - 2, i === sel ? YELLOW : CREAM);
    px.sprite(STACK_GLYPHS[i], x + 2, y + 2, { "#": INK });
  });

  const lit = since >= PULSE.travel && since < PULSE.travel + PULSE.glow;
  board(px, sel + 1, l.board.x, l.board.y, lit ? { rim: INK, fill: YELLOW, ink: INK } : { rim: INK, fill: INK, ink: CREAM });
}
