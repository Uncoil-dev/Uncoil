// @vitest-environment node
import { describe, expect, it } from "vitest";
import { shares } from "./stacked-chart";

describe("shares", () => {
  it("turns a bar's values into whole percentages that always add up to 100", () => {
    expect(shares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(shares([30, 52, 6, 12])).toEqual([30, 52, 6, 12]);
    expect(shares([0, 0])).toEqual([0, 0]);
  });
});
