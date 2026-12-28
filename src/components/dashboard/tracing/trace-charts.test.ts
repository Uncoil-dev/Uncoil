import { describe, expect, it } from "vitest";
import { axisLabels, niceMax } from "./trace-charts";

const count = (value: number) => String(Math.round(value));

describe("axisLabels", () => {
  it("does not repeat a label when a count axis tops out at 1", () => {
    expect(axisLabels(1, count).map((label) => label.text)).toEqual(["0", "", "1"]);
  });

  it("labels all three gridlines when they read differently", () => {
    expect(axisLabels(10, count).map((label) => label.text)).toEqual(["0", "5", "10"]);
  });
});

describe("niceMax", () => {
  it("never cuts the tallest bar and wastes less height on a low chart", () => {
    for (const value of [1, 3, 7, 53, 1060, 41_700]) {
      expect(niceMax(value, true)).toBeGreaterThanOrEqual(value);
      expect(niceMax(value, true)).toBeLessThanOrEqual(niceMax(value));
    }
    expect(niceMax(1060)).toBe(2000);
    expect(niceMax(1060, true)).toBe(1200);
  });
});
