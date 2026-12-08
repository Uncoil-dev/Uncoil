import { describe, expect, it } from "vitest";
import { FIELD_COLS, FIELD_ROWS, fieldCells } from "./closing-field";

describe("closing field", () => {
  it("draws the same field on every visit", () => {
    expect(fieldCells()).toEqual(fieldCells());
  });

  it("is denser at the bottom than the top, with yellow kept to a few accents", () => {
    const cells = fieldCells();
    const top = cells.filter((c) => c.y < 2).length;
    const bottom = cells.filter((c) => c.y >= FIELD_ROWS - 2).length;
    expect(bottom).toBeGreaterThan(top * 2);
    expect(cells.filter((c) => c.yellow).length).toBeLessThan(cells.length / 6);
    expect(cells.every((c) => c.x >= 0 && c.x < FIELD_COLS)).toBe(true);
  });
});
