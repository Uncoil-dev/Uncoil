import { describe, expect, it } from "vitest";
import { contextGrowth } from "./trace-context-growth";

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
