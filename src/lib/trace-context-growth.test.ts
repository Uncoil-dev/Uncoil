import { describe, expect, it } from "vitest";
import { contextGrowth, growthBars } from "./trace-context-growth";

const step = (spanId: string, createdAt: string, inputTokens?: number) => ({ spanId, createdAt, inputTokens });

describe("contextGrowth", () => {
  it("orders calls by time and flags inputs above twice the first call", () => {
    const points = contextGrowth([
      step("c", "2026-01-01T00:00:03Z", 2001), step("a", "2026-01-01T00:00:01Z", 1000), step("b", "2026-01-01T00:00:02Z", 2000),
    ]);
    expect(points.map((p) => p.spanId)).toEqual(["a", "b", "c"]);
    expect(points.map((p) => p.grown)).toEqual([false, false, true]);
    expect(points[2].ratio).toBeCloseTo(2.001);
  });

  it("skips steps with no input count and needs two calls", () => {
    expect(contextGrowth([step("a", "2026-01-01T00:00:01Z", 500), step("b", "2026-01-01T00:00:02Z", 0)])).toEqual([]);
    expect(contextGrowth([])).toEqual([]);
  });
});

describe("growthBars", () => {
  const points = (tokens: number[]) => contextGrowth(tokens.map((t, i) => step(`s${i}`, new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), t)));

  it("keeps one bar per call while they fit", () => {
    const bars = growthBars(points([100, 150, 300]), 10);
    expect(bars.map((b) => [b.inputTokens, b.grown, b.calls])).toEqual([[100, false, 1], [150, false, 1], [300, true, 1]]);
  });

  it("folds long runs into at most the bar limit, keeping each group's largest call and any flag", () => {
    const tokens = Array.from({ length: 499 }, (_, i) => (i === 400 ? 5000 : 1000));
    const bars = growthBars(points(tokens), 120);
    expect(bars.length).toBeLessThanOrEqual(120);
    expect(bars.reduce((sum, b) => sum + b.calls, 0)).toBe(499);
    expect(bars.filter((b) => b.grown)).toHaveLength(1);
    expect(Math.max(...bars.map((b) => b.inputTokens))).toBe(5000);
    expect(bars[0].firstIndex).toBe(0);
  });
});
