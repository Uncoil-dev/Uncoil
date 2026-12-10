import { describe, expect, it } from "vitest";

import { pixelFace } from "./pixel-face";

describe("pixelFace", () => {
  it("gives the same face for the same name and a different one for another name", () => {
    expect(pixelFace("Ada Lovelace")).toEqual(pixelFace("  ada lovelace "));
    expect(pixelFace("Ada Lovelace")).not.toEqual(pixelFace("Grace Hopper"));
  });

  it("is a square that mirrors left to right", () => {
    const grid = pixelFace("Kristoffer", 8);
    expect(grid).toHaveLength(8);
    for (const row of grid) {
      expect(row).toHaveLength(8);
      expect(row).toEqual([...row].reverse());
    }
  });

  it("still draws something for an empty name", () => {
    expect(pixelFace("").flat().some((cell) => cell !== 0)).toBe(true);
  });
});
