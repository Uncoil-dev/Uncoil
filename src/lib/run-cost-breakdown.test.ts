import { expect, test } from "vitest";
import { runCostBreakdown, type CostSpan } from "./run-cost-breakdown";

const span = (spanId: string, second: number, extra: Partial<CostSpan> = {}): CostSpan => ({
  spanId, parentSpanId: "root", spanType: "tool", name: "search", input: '{"q":"refund"}',
  createdAt: `2026-01-01T00:00:${String(second).padStart(2, "0")}Z`, ...extra,
});

test("splits cost into shares, finds the top step and counts repeated identical calls as waste", () => {
  const result = runCostBreakdown([
    span("a", 1, { costUsd: 0.02 }),
    span("b", 2, { costUsd: 0.06, name: "plan", spanType: "llm" }),
    span("c", 3, { costUsd: 0.02, input: '{ "q": "refund" }' }),
  ]);
  expect(result.totalUsd).toBeCloseTo(0.1);
  expect(result.steps.map((s) => s.share)).toEqual([expect.closeTo(0.2), expect.closeTo(0.6), expect.closeTo(0.2)]);
  expect(result.mostExpensive?.spanId).toBe("b");
  expect(result.wastedUsd).toBeCloseTo(0.02);
  expect(result.wastedShare).toBeCloseTo(0.2);
  expect(result.steps.map((s) => s.repeated)).toEqual([false, false, true]);
});

test("a parent that carries its children's cost is not counted twice", () => {
  const result = runCostBreakdown([
    span("root", 1, { parentSpanId: undefined, spanType: "agent", name: "run", costUsd: 0.1 }),
    span("mid", 2, { parentSpanId: "root", name: "mid", costUsd: 0.1 }),
    span("leaf1", 3, { parentSpanId: "mid", name: "x", costUsd: 0.04 }),
    span("leaf2", 4, { parentSpanId: "mid", name: "y", costUsd: 0.06 }),
  ]);
  expect(result.totalUsd).toBeCloseTo(0.1);
  expect(result.steps.map((s) => s.spanId)).toEqual(["leaf1", "leaf2"]);
});

test("missing, invalid or zero cost gives an empty breakdown without NaN", () => {
  const result = runCostBreakdown([span("a", 1), span("b", 2, { costUsd: NaN }), span("c", 3, { costUsd: 0 })]);
  expect(result).toMatchObject({ totalUsd: 0, steps: [], wastedUsd: 0, wastedShare: 0, mostExpensive: null });
  expect(runCostBreakdown([])).toMatchObject({ totalUsd: 0, mostExpensive: null });
});

test("reports input-token growth across model calls in start order", () => {
  const llm = (id: string, second: number, inputTokens: number) => span(id, second, { spanType: "llm", name: "chat", costUsd: 0.01, input: id, inputTokens });
  const { contextGrowth } = runCostBreakdown([llm("b", 2, 2500), llm("a", 1, 1000), llm("c", 3, 800)]);
  expect(contextGrowth.map((p) => [p.spanId, p.grown])).toEqual([["a", false], ["b", true], ["c", false]]);
});
