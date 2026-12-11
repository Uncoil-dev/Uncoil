import { expect, test } from "vitest";
import { boardLayout, sameLayout, tileHeight } from "./widget-layout";

test("tiles never moved flow below saved ones: wide across, half two to a row, numbers three to a row", () => {
  const layout = boardLayout([
    { id: "saved", position: 3, layout: { x: 6, y: 0, w: 6, h: 5 } },
    { id: "wide", position: 0, wide: true },
    { id: "half-a", position: 1 },
    { id: "half-b", position: 2 },
    { id: "num-a", position: 4, small: true },
    { id: "num-b", position: 5, small: true },
  ]);
  expect(layout).toEqual([
    { i: "saved", x: 6, y: 0, w: 6, h: 5 },
    { i: "wide", x: 0, y: 5, w: 12, h: 7 },
    { i: "half-a", x: 0, y: 12, w: 6, h: 7 },
    { i: "half-b", x: 6, y: 12, w: 6, h: 7 },
    { i: "num-a", x: 0, y: 19, w: 4, h: 4 },
    { i: "num-b", x: 4, y: 19, w: 4, h: 4 },
  ]);
});

test("sameLayout ignores order but not a moved tile", () => {
  const a = [{ i: "a", x: 0, y: 0, w: 6, h: 7 }, { i: "b", x: 6, y: 0, w: 6, h: 7 }];
  expect(sameLayout(a, [...a].reverse())).toBe(true);
  expect(sameLayout(a, [a[0], { ...a[1], y: 7 }])).toBe(false);
  expect(tileHeight(7)).toBe(7 * 40 + 6 * 16);
});
