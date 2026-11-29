import { describe, expect, it } from "vitest";
import { robotFootprint, robotInFront } from "./hero-art";
import { CREAM, Px } from "./pixels";

const SKY_A = 0x01020304;
const SKY_B = 0x05060708;
const LOOK = { swap: true, plank: true, solid: true };

/** Draws the dawn robot over a sky and returns the cells it covers, as "x,y". */
function covered(sky: (x: number, y: number) => number, frame = 1) {
  const px = new Px(40, 40);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) px.set(x, y, sky(x, y));
  robotInFront(px, 20, 30, frame, false, false, LOOK);
  const cells: [number, number][] = [];
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (px.buf[y * 40 + x] !== sky(x, y)) cells.push([x, y]);
  return { px, cells };
}

const key = (x: number, y: number) => `${x},${y}`;
const around = [[-1, 0], [1, 0], [0, -1], [0, 1]];

describe("the dawn robot", () => {
  it("is outlined by one cream cell that follows its silhouette, with no filled box behind it", () => {
    for (const frame of [0, 1, 2, 3]) {
      const { body, edge } = robotFootprint(LOOK, frame, 30);
      const inBody = new Set(body.map(([x, y]) => key(x, y)));
      // The silhouette is the body plus any pocket of sky it fully encloses (between the arms and
      // under the plank), found independently here by flooding in from outside.
      const xs = body.map(([x]) => x);
      const ys = body.map(([, y]) => y);
      const [x0, x1, y0, y1] = [Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...ys) - 2, Math.max(...ys) + 2];
      const outside = new Set<string>([key(x0, y0)]);
      for (const queue = [[x0, y0]]; queue.length; ) {
        const [x, y] = queue.pop()!;
        for (const [dx, dy] of around) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < x0 || nx > x1 || ny < y0 || ny > y1 || inBody.has(key(nx, ny)) || outside.has(key(nx, ny))) continue;
          outside.add(key(nx, ny));
          queue.push([nx, ny]);
        }
      }
      const border = new Set<string>();
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          if (inBody.has(key(x, y)) || !outside.has(key(x, y))) continue;
          if (around.some(([dx, dy]) => inBody.has(key(x + dx, y + dy)))) border.add(key(x, y));
        }
      // Pockets the body encloses are part of the silhouette, so they are edged like the rest.
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!inBody.has(key(x, y)) && !outside.has(key(x, y))) border.add(key(x, y));
      expect(new Set(edge.map(([x, y]) => key(x, y))), `frame ${frame}`).toEqual(border);
      // Nothing is both body and edge.
      expect(edge.some(([x, y]) => inBody.has(key(x, y)))).toBe(false);
    }
  });

  it("paints exactly its body and its edge, the same over a plain and a dithered sky, edge in cream", () => {
    for (const frame of [0, 1, 2, 3]) {
      const plain = covered(() => SKY_A, frame);
      const busy = covered((x, y) => ((x + y) % 2 ? SKY_A : SKY_B), frame);
      expect(busy.cells).toEqual(plain.cells);
      const { body, edge } = robotFootprint(LOOK, frame, 30);
      const want = new Set([...body, ...edge].map(([x, y]) => key(20 + x, y)));
      expect(new Set(plain.cells.map(([x, y]) => key(x, y)))).toEqual(want);
      for (const [x, y] of edge) expect(plain.px.buf[y * 40 + 20 + x] >>> 0, `edge ${x},${y}`).toBe(CREAM >>> 0);
    }
  });
});
