import { expect, test } from "vitest";
import { facetValues, parseTraceFilters } from "./trace-filters";
import { customQuery, describeConfig, METRICS } from "./custom-widget";

test("a chart's filters reach the trace route as the same filters the trace list uses", () => {
  const query = new URLSearchParams(customQuery(1_000_000, 2_000_000, [
    { key: "traceName", value: "support" }, { key: "traceName", value: "a,b" }, { key: "environment", value: "production" }, { key: "status", value: "error" },
  ]));
  const parsed = parseTraceFilters(query, 3_000_000);
  expect(parsed).toMatchObject({ fromMs: 1_000_000, toMs: 2_000_000, status: "error", facets: { traceName: ["support", "a,b"], environment: ["production"] } });
  expect(facetValues(query.get("traceName"))).toEqual(["support", "a,b"]);
});

test("ratio metrics divide the bucket's own numbers and leave empty periods blank", () => {
  const empty = { traces: 0, errors: 0, costUsd: 0, tokens: 0, p50DurationMs: null, p95DurationMs: null };
  expect(METRICS.cost_per_run.bucket({ ...empty, traces: 4, costUsd: 2 })).toBe(0.5);
  expect(METRICS.cost_per_run.bucket(empty)).toBeNull();
  expect(METRICS.failure_rate.bucket({ ...empty, traces: 10, errors: 1 })).toBe(0.1);
  expect(METRICS.tokens.total({ traces: 1, errors: 0, p50DurationMs: 0, p95DurationMs: 0, totalCostUsd: 0, inputTokens: 5, outputTokens: 7 })).toBe(12);
  expect(METRICS.p95_time.total({ traces: 0, errors: 0, p50DurationMs: 0, p95DurationMs: 0, totalCostUsd: 0, inputTokens: 0, outputTokens: 0 })).toBeNull();
});

test("the description names the metric and every filter in plain words", () => {
  expect(describeConfig({ title: "x", metric: "cost", view: "line", filters: [{ key: "traceName", value: "support" }, { key: "status", value: "error" }] })).toBe("Spend · agent support · failed runs");
});
