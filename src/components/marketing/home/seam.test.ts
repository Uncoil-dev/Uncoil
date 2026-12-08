import { describe, expect, it } from "vitest";
import { SEAM_COLS, SEAM_ROWS, seamCells } from "./seam";

describe("pixel seam", () => {
  it("gets denser toward the lower colour", () => {
    const cells = seamCells(3).filter((c) => !c.accent);
    const perRow = Array.from({ length: SEAM_ROWS }, (_, y) => cells.filter((c) => c.y === y).length);
    expect(perRow[0]).toBeLessThan(perRow[SEAM_ROWS - 1]);
    expect(perRow[SEAM_ROWS - 1]).toBeGreaterThan(SEAM_COLS * 0.7);
  });

  it("is deterministic, has a few accents and stays in bounds", () => {
    expect(seamCells(5)).toEqual(seamCells(5));
    const cells = seamCells(5);
    const accents = cells.filter((c) => c.accent).length;
    expect(accents).toBeGreaterThan(0);
    expect(accents).toBeLessThan(20);
    expect(cells.every((c) => c.x >= 0 && c.x < SEAM_COLS && c.y >= 0 && c.y < SEAM_ROWS)).toBe(true);
  });
});
