import { describe, expect, it } from "vitest";
import { bandCells } from "./dark-field";

const rowCount = (cells: { y: number }[], y: number) => cells.filter((c) => c.y === y).length;

describe("bandCells", () => {
  it("is the same on every call", () => {
    expect(bandCells("top", 7)).toEqual(bandCells("top", 7));
  });
  it("is thick at the outer edge and thins inward", () => {
    const top = bandCells("top", 7);
    expect(rowCount(top, 0)).toBeGreaterThan(rowCount(top, 8));
    const bottom = bandCells("bottom", 11);
    expect(rowCount(bottom, 9)).toBeGreaterThan(rowCount(bottom, 1));
  });
});
